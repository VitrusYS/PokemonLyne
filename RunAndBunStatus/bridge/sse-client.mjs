// A false write result means the writable buffer is full, not that the client disconnected.
// Keep one latest envelope while waiting for drain; its observation buffer retains recent turns.
export function createSseClient(res, onClose) {
  let blocked = false,
    pending = null,
    closed = false;
  function cleanup() {
    if (closed) return;
    closed = true;
    pending = null;
    res.off('drain', drain);
    res.off('close', cleanup);
    res.off('error', fail);
    onClose();
  }
  function fail() {
    cleanup();
    res.destroy();
  }
  function send(event) {
    if (closed) return;
    if (res.destroyed || res.writableEnded) return cleanup();
    if (blocked) {
      pending = event;
      return;
    }
    try {
      blocked = !res.write(event);
    } catch {
      fail();
    }
  }
  function drain() {
    blocked = false;
    if (pending !== null) {
      const event = pending;
      pending = null;
      send(event);
    }
  }
  res.on('drain', drain);
  res.on('close', cleanup);
  res.on('error', fail);
  return {
    send,
    heartbeat() {
      if (!closed && !blocked) send(': heartbeat\n\n');
    },
    close: fail,
  };
}
