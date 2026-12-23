// Check that a combined mid-end module is fit to release: it needs no imports
// beyond those wasm-midend.md promises, covers every puzzle, and can generate
// a default game of each.
//
// Usage: node smoke-test.mjs <puzzles-midend.wasm> <expected number of puzzles>
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [path, expectedCount] = process.argv.slice(2);
const wasm = await WebAssembly.compile(await readFile(path));

let exports;
const text = (ptr) => {
  const bytes = new Uint8Array(exports.memory.buffer);
  return new TextDecoder().decode(bytes.subarray(ptr, bytes.indexOf(0, ptr)));
};

const noop = () => 0;
const env = {
  wasmmid_fatal_error: (message) => {
    throw new Error(text(message));
  },
  wasmmid_get_date_64: () => BigInt(Date.now()),
};
for (const name of [
  "wasmmid_default_colour",
  "wasmmid_activate_timer",
  "wasmmid_deactivate_timer",
  "wasmmid_draw_text",
  "wasmmid_draw_rect",
  "wasmmid_draw_line",
  "wasmmid_draw_thick_line",
  "wasmmid_draw_polygon",
  "wasmmid_draw_circle",
  "wasmmid_draw_update",
  "wasmmid_clip",
  "wasmmid_unclip",
  "wasmmid_start_draw",
  "wasmmid_end_draw",
  "wasmmid_status_bar",
  "wasmmid_blitter_new",
  "wasmmid_blitter_free",
  "wasmmid_blitter_save",
  "wasmmid_blitter_load",
  "wasmmid_ids_changed",
  "emscripten_notify_memory_growth",
]) {
  env[name] = noop;
}

const wasi_snapshot_preview1 = {
  environ_get: noop,
  environ_sizes_get: (count, size) => {
    const view = new DataView(exports.memory.buffer);
    view.setUint32(count, 0, true);
    view.setUint32(size, 0, true);
    return 0;
  },
  fd_close: noop,
  fd_seek: noop,
  // A failed assertion says what went wrong only on stderr; the trap that
  // follows says nothing.
  fd_write: (fd, iovs, count, written) => {
    const view = new DataView(exports.memory.buffer);
    let total = 0;
    for (let i = 0; i < count; i++) {
      const ptr = view.getUint32(iovs + 8 * i, true);
      const len = view.getUint32(iovs + 8 * i + 4, true);
      process.stderr.write(new Uint8Array(exports.memory.buffer.slice(ptr, ptr + len)));
      total += len;
    }
    view.setUint32(written, total, true);
    return 0;
  },
};

// Instantiation fails if the module has grown an import that isn't listed
// above, which would break every existing front end.
const instance = await WebAssembly.instantiate(wasm, { env, wasi_snapshot_preview1 });
exports = instance.exports;
exports._initialize();

const count = exports.wasmmid_game_count();
assert.equal(count, Number(expectedCount), "number of puzzles in the module");
for (let i = 0; i < count; i++) {
  const name = text(exports.wasmmid_game_name(exports.wasmmid_game_at(i)));
  const me = exports.wasmmid_midend_new(i);
  exports.midend_new_game(me);
  const id = exports.midend_get_game_id(me);
  assert.notEqual(text(id), "", `${name} has a game id`);
  exports.free(id);
  exports.midend_free(me);
  console.log(`ok ${i + 1} ${name}`);
}
