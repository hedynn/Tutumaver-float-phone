// A tiny synthetic Web Locks manager shared by isolated test app instances.
exports.createWalletLockFixture = function createWalletLockFixture() {
  const buckets = new Map();
  return { request(name, options, callback) {
    const bucket = buckets.get(name) || {active:new Set(),queue:[]};
    buckets.set(name,bucket);
    return new Promise((resolve,reject) => {
      const mode = options.mode || "exclusive";
      const canEnter = mode => !bucket.active.size
        || (mode === "shared" && [...bucket.active].every(row => row.mode === "shared"));
      const pump = () => {
        while (bucket.queue.length && canEnter(bucket.queue[0].mode)) {
          const row = bucket.queue.shift();
          bucket.active.add(row);
          Promise.resolve().then(() => row.callback({name,mode:row.mode})).then(
            value => {bucket.active.delete(row); row.resolve(value); pump();},
            error => {bucket.active.delete(row); row.reject(error); pump();},
          );
        }
      };
      if (options.ifAvailable && (!canEnter(mode) || bucket.queue.length)) {
        Promise.resolve().then(() => callback(null)).then(resolve,reject);
      } else {
        bucket.queue.push({mode,callback,resolve,reject});
        pump();
      }
    });
  }};
};
