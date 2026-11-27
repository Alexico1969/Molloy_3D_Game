# Publishing Code Rooms on molloycs.org/3dpythongame

The game is a folder of files that you upload with FileZilla. The leaderboard is one PHP script that stores
scores in a MySQL database on your Webreus hosting. Steps 1–3 are needed only **once**; after that, every
update is step 4.

## 1. Create the database (once)

In the Webreus control panel:

1. Go to **MySQL databases** (in DirectAdmin: *Account Manager → MySQL Management*; in Plesk: *Databases*).
2. Create a new database, e.g. `coderooms`, with a new database user and a strong password.
   The panel usually adds a prefix, so the real names look like `abc123_coderooms`. **Write down** the
   database name, user name, password and host (usually `localhost`).
3. Open **phpMyAdmin**, click your new database on the left, open the **SQL** tab, paste the contents of
   [`server/scores.sql`](server/scores.sql) and click **Go**. A table called `scores` appears.

## 2. Make config.php (once)

1. In the project, copy `public/api/config.example.php` to **`public/api/config.php`** (same folder).
2. Open `config.php` and fill in the four values from step 1. Save.

`config.php` holds the database password, so it is never stored in git (it is in `.gitignore`), and the
`api/.htaccess` file stops visitors from downloading it.

## 3. Build and upload (first time)

1. Build the game in the project folder:

   ```powershell
   npm.cmd run build
   ```

   This creates the `dist` folder. It also copies your `config.php` into `dist/api/`.

2. In FileZilla, connect to your Webreus FTP account. On the right (the server), open the folder where
   molloycs.org's website lives, usually `public_html` (DirectAdmin: `domains/molloycs.org/public_html`;
   Plesk: `httpdocs`). Create a folder **`3dpythongame`** there and open it.
3. On the left (your computer), open the project's **`dist`** folder, select **everything inside it**,
   including the `api` folder, and drag it to the right.

   FileZilla hides files that start with a dot by default. To be sure `api/.htaccess` is uploaded, turn
   on *Server → Force showing hidden files*.

The server should now contain:

```
3dpythongame/index.html
3dpythongame/rooms.json
3dpythongame/py-worker.js
3dpythongame/assets/...
3dpythongame/api/leaderboard.php
3dpythongame/api/config.php
3dpythongame/api/.htaccess
```

## 4. Test it

1. Open <https://molloycs.org/3dpythongame/api/leaderboard.php?check=1>.
   It should show: `{"ok":true,"message":"The leaderboard is working.","scores":0}`.
   If it shows an error instead, the message says what to fix (missing config, wrong password, table not
   created). If you see PHP code or a download, PHP is not enabled for the site; check the control panel.
2. Open <https://molloycs.org/3dpythongame/api/config.php>. It must **not** show your password
   (an empty page or "Forbidden" is correct).
3. Open <https://molloycs.org/3dpythongame/>, play room 1, and give up in room 2. The report should say
   "Saved to the leader board.", and the **Leader board** button should show your name.
4. Delete that test score (see below).

## Updating the game later

1. Make your changes, then run `npm.cmd run build` again.
2. Upload the contents of `dist` again and let FileZilla **overwrite** existing files.

To change only the questions, you can also edit `rooms.json` and upload just that one file.

## Managing scores

In phpMyAdmin, open the `scores` table → **Browse**. To remove a score (a test run or an inappropriate name),
tick the row and click **Delete**. To clear the whole leaderboard, use the **Empty** option on the table.

## Notes

- Everything is built for the address `/3dpythongame/`. To publish somewhere else, change `PUBLISH_PATH`
  in `vite.config.js` and rebuild.
- During `npm run dev` on your own computer the leaderboard can't load, because PHP only runs on the web
  server. Everything else works locally.
