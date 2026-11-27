// Runs Python questions with Pyodide in a background thread so the game never freezes.
importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');

const RUNNER = `
import sys, io

def _run(src):
    buf = io.StringIO()
    old = sys.stdout
    sys.stdout = buf
    try:
        exec(compile(src, "<question>", "exec"), {"__name__": "__main__"})
    except Exception as e:
        print(f"{type(e).__name__}: {e}")
    finally:
        sys.stdout = old
    return buf.getvalue()
`;

let run = null;

loadPyodide()
  .then((py) => {
    py.runPython(RUNNER);
    run = py.globals.get('_run');
    postMessage({ type: 'ready' });
  })
  .catch((err) => postMessage({ type: 'error', message: String(err) }));

onmessage = (e) => {
  const { id, code } = e.data;
  try {
    postMessage({ type: 'result', id, ok: true, output: run(code) });
  } catch (err) {
    postMessage({ type: 'result', id, ok: false, output: String(err) });
  }
};
