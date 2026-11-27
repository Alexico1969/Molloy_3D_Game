// Small wrapper around the Pyodide web worker (public/py-worker.js).
const TIMEOUT_MS = 5000;

let worker = null;
let readyPromise = null;
let nextId = 1;
const pending = new Map();

function spawn(onStatus) {
  worker = new Worker(`${import.meta.env.BASE_URL}py-worker.js`);
  readyPromise = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'ready') { onStatus?.('ready'); resolve(); }
      else if (msg.type === 'error') { onStatus?.('error', msg.message); reject(new Error(msg.message)); }
      else if (msg.type === 'result') {
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        clearTimeout(p.timer);
        msg.ok ? p.resolve(msg.output) : p.reject(new Error(msg.output));
      }
    };
    worker.onerror = (e) => { onStatus?.('error', e.message); reject(new Error(e.message)); };
  });
  readyPromise.catch(() => {});
}

let statusCb = null;
export function initPython(onStatus) {
  statusCb = onStatus;
  onStatus?.('loading');
  spawn(onStatus);
  return readyPromise;
}

/** Runs Python source and resolves with everything it printed. */
export async function runPython(code) {
  await readyPromise;
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      // Probably an infinite loop: kill the worker and start a fresh one.
      pending.delete(id);
      worker.terminate();
      spawn(statusCb);
      reject(new Error('Python took too long (infinite loop?)'));
    }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, code });
  });
}
