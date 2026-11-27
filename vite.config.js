import { defineConfig } from 'vite';

// The published game lives at https://molloycs.org/3dpythongame/ . Building with that base makes every
// file address absolute, so the game works with or without the trailing slash in the link.
// To publish somewhere else, change PUBLISH_PATH (keep the slashes) and rebuild.
const PUBLISH_PATH = '/3dpythongame/';

// `npm run dev` serves at the root; `npm run build` and `npm run preview` use the published path.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? PUBLISH_PATH : '/',
}));
