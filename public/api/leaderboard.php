<?php
/**
 * Code Rooms leaderboard API (runs on the web server, next to the game).
 *
 *   GET  leaderboard.php            -> top 15: [{name, rooms_completed, total_ms, finished}, ...]
 *   GET  leaderboard.php?limit=N    -> top N (1-100)
 *   GET  leaderboard.php?check=1    -> {"ok":true,...} when the database connection and table work
 *   POST leaderboard.php            -> save a run. JSON body:
 *        {"name":"...", "rooms_completed":7, "total_rooms":20, "total_ms":123456, "finished":false}
 *
 * Ranking: each name once with its best run; most rooms completed first, then the lowest total time.
 * Database details are read from config.php in this folder (copy config.example.php to start).
 * Written for PHP 7.4+ and MySQL 5.7+ / MariaDB 10.2+.
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const MAX_NAME_LENGTH = 24;
const MAX_ROOMS = 100;
const MAX_TOTAL_MS = 86400000; // 24 hours
const MAX_BODY_BYTES = 2048;

function reply(int $status, array $data): void
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function text_length(string $s): int
{
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

function text_lower(string $s): string
{
    return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
}

function whole_number($value): ?int
{
    if (is_int($value)) return $value;
    if (is_float($value) && floor($value) === $value) return (int) $value;
    if (is_string($value) && preg_match('/^\d{1,9}$/', $value)) return (int) $value;
    return null;
}

// ---- Connect -----------------------------------------------------------------------------------

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) {
    reply(500, ['error' => 'The leaderboard is not set up yet: api/config.php is missing.']);
}
$config = require $configFile;
if (!is_array($config) || !isset($config['host'], $config['database'], $config['user'], $config['password'])) {
    reply(500, ['error' => 'api/config.php is incomplete (needs host, database, user and password).']);
}

try {
    $pdo = new PDO(
        'mysql:host=' . $config['host'] . ';dbname=' . $config['database'] . ';charset=utf8mb4',
        (string) $config['user'],
        (string) $config['password'],
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]
    );
} catch (PDOException $e) {
    reply(500, ['error' => 'Could not connect to the database. Check the details in api/config.php.']);
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// ---- Read the leaderboard ----------------------------------------------------------------------

if ($method === 'GET') {
    try {
        if (isset($_GET['check'])) {
            $count = (int) $pdo->query('SELECT COUNT(*) FROM scores')->fetchColumn();
            reply(200, ['ok' => true, 'message' => 'The leaderboard is working.', 'scores' => $count]);
        }

        $limit = whole_number($_GET['limit'] ?? 15) ?? 15;
        $limit = max(1, min(100, $limit));

        // For each name, keep its best run (most rooms, then fastest, then earliest); then rank those.
        $sql = 'SELECT s.name, s.rooms_completed, s.total_ms, s.finished
                FROM scores s
                WHERE s.id = (
                    SELECT b.id FROM scores b
                    WHERE b.name_key = s.name_key
                    ORDER BY b.rooms_completed DESC, b.total_ms ASC, b.id ASC
                    LIMIT 1
                )
                ORDER BY s.rooms_completed DESC, s.total_ms ASC, s.id ASC
                LIMIT ' . $limit; // $limit is a validated integer
        $rows = $pdo->query($sql)->fetchAll();

        $out = array_map(function (array $r): array {
            return [
                'name' => $r['name'],
                'rooms_completed' => (int) $r['rooms_completed'],
                'total_ms' => (int) $r['total_ms'],
                'finished' => (bool) $r['finished'],
            ];
        }, $rows);
        echo json_encode($out, JSON_UNESCAPED_UNICODE);
        exit;
    } catch (PDOException $e) {
        reply(500, ['error' => 'Could not read the scores. Has scores.sql been run in phpMyAdmin?']);
    }
}

// ---- Save a score ------------------------------------------------------------------------------

if ($method === 'POST') {
    $raw = file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1);
    if ($raw === false || strlen($raw) > MAX_BODY_BYTES) reply(413, ['error' => 'Request too large.']);
    $data = json_decode($raw, true);
    if (!is_array($data)) reply(400, ['error' => 'Expected a JSON object.']);

    $name = is_string($data['name'] ?? null) ? $data['name'] : '';
    $name = trim(preg_replace('/[\x00-\x1F\x7F]/u', '', $name) ?? '');
    $rooms = whole_number($data['rooms_completed'] ?? null);
    $total = whole_number($data['total_rooms'] ?? null);
    $ms = whole_number($data['total_ms'] ?? null);
    $finished = ($data['finished'] ?? false) === true;

    if ($name === '' || text_length($name) > MAX_NAME_LENGTH) reply(400, ['error' => 'Name must be 1-24 characters.']);
    if ($total === null || $total < 1 || $total > MAX_ROOMS) reply(400, ['error' => 'Invalid total_rooms.']);
    if ($rooms === null || $rooms < 1 || $rooms > $total) reply(400, ['error' => 'Invalid rooms_completed.']);
    if ($ms === null || $ms < 0 || $ms > MAX_TOTAL_MS) reply(400, ['error' => 'Invalid total_ms.']);
    if ($finished && $rooms !== $total) reply(400, ['error' => 'A finished run must complete every room.']);

    try {
        $stmt = $pdo->prepare(
            'INSERT INTO scores (name, name_key, rooms_completed, total_rooms, total_ms, finished)
             VALUES (:name, :name_key, :rooms, :total, :ms, :finished)'
        );
        $stmt->execute([
            ':name' => $name,
            ':name_key' => text_lower($name),
            ':rooms' => $rooms,
            ':total' => $total,
            ':ms' => $ms,
            ':finished' => $finished ? 1 : 0,
        ]);
        reply(201, ['ok' => true]);
    } catch (PDOException $e) {
        reply(500, ['error' => 'Could not save the score.']);
    }
}

header('Allow: GET, POST');
reply(405, ['error' => 'Method not allowed.']);
