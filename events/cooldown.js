const expirations = new Map();

function add(id, durationMs = 5000) {
  expirations.set(id, Date.now() + durationMs);
}

function remove(id) {
  expirations.delete(id);
}

function is(id) {
  const expiresAt = expirations.get(id);
  if (!expiresAt) return false;
  if (Date.now() >= expiresAt) {
    expirations.delete(id);
    return false;
  }
  return true;
}

function setTime(timerSeconds, id) {
  expirations.set(id, Date.now() + Number(timerSeconds) * 1000);
  return expirations;
}

function getTime(id) {
  const expiresAt = expirations.get(id);
  if (!expiresAt) return undefined;
  const remaining = Math.ceil((expiresAt - Date.now()) / 1000);
  if (remaining <= 0) {
    expirations.delete(id);
    return undefined;
  }
  return remaining;
}

module.exports = {
  add,
  remove,
  is,
  setTime,
  getTime
};
