<?php
// Leaderboard database details.
//
// 1. Make a copy of this file named config.php, in this same folder (api/).
// 2. Fill in the details of the MySQL database you created in the Webreus control panel.
// 3. Run `npm run build`: it copies config.php into dist/api/ with the rest of the game. Upload as usual.
//    config.php is never stored in git (.gitignore), visitors can't download it (see .htaccess),
//    and opening it in a browser shows nothing. See PUBLISHING.md for all steps.
return [
    'host'     => 'localhost',          // usually "localhost" on Webreus; use what the control panel shows
    'database' => 'YOUR_DATABASE_NAME', // e.g. "abc123_coderooms"
    'user'     => 'YOUR_DATABASE_USER', // e.g. "abc123_coderooms"
    'password' => 'YOUR_DATABASE_PASSWORD',
];
