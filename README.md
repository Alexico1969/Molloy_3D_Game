# Code Rooms

A small 3D browser game (three.js + Pyodide). A student walks from room to room. At each door there is a
console with a short Python program. The password is what the program prints.

## Run it

```
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173). `npm run build` makes a static `dist/` folder you can
host anywhere (GitHub Pages, a school web server…).

Testing tip: `http://localhost:5173/?room=3` starts at room 3.

## Adding rooms

All rooms live in [`public/rooms.json`](public/rooms.json). Append an object to `rooms` and the level is
built automatically: no code changes needed. Each room is placed after the previous one, in the direction of
the previous room's `exit`.

```json
{
  "title": "Room 5 · Dictionaries",
  "exit": "north",
  "stairs": "up",
  "wallColor": "#d4dcec",
  "question": {
    "code": "d = {'a': 1}\nprint(d.get('b', 0))",
    "answer": "0",
    "prompt": "What will be printed?",
    "hints": ["get() returns the second argument when the key is missing."],
    "ignoreCase": false,
    "ignoreSpaces": false,
    "accept": []
  }
}
```

| Field | Meaning |
| --- | --- |
| `title` | Shown on the sign above the door and on the console. |
| `exit` | Wall the exit door is in: `north`, `east`, `south` or `west`. It can't be the wall you came in through. |
| `stairs` | `"up"` or `"down"`: the exit leads to a staircase to the next storey. Leave it out for a flat corridor. |
| `wallColor` | Optional wall colour. |
| `question.code` | Python code (use `\n` for new lines and 4 spaces for indentation). |
| `question.answer` | Answer key. Used only if Python can't load (offline). If it disagrees with what Python prints, the browser console shows a warning. |
| `question.hints` | Shown one at a time, after each wrong answer. |
| `question.ignoreCase` / `ignoreSpaces` | Make the check more forgiving, e.g. `[1,2]` matches `[1, 2]`. |
| `question.accept` | Extra answers that also count as correct. |

The correct answer is worked out by **running the code with Pyodide** (real Python in the browser), so a
typo in the answer key can't fail a student. If the code raises an error, the expected answer ends with the
error line, e.g. `ZeroDivisionError: division by zero`, so error questions work too.

If two rooms on the same storey would overlap, the browser console warns you. Change an `exit` or add stairs.

## Pictures on the walls

Every image (`.png`, `.jpg`, `.jpeg` or `.webp`) in the `assets/` folder is hung, framed, on a wall without a door.
The file name becomes the caption, so `Joe Touzin.png` gets the plate "Joe Touzin". The pictures are spread
across the rooms in alphabetical order. Add, remove or rename files there, then reload the page.

## Code map

- `src/config.js`: sizes (room, doors, stairs, walk speed)
- `src/level.js`: places rooms from the JSON and builds walls, doors, consoles, corridors and stairs
- `src/character.js`: the placeholder animated student (idle, walk, read, type, cheer). It can be swapped for a rigged `.glb` model later.
- `src/python.js` + `public/py-worker.js`: Pyodide in a web worker (with a 5 s timeout)
- `src/answers.js`: answer comparison
- `src/main.js`: game flow, camera, UI
