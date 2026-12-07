/* Audio blobs belong in IndexedDB, not size-limited localStorage. No network upload. */
window.AudioStore = (() => {
  const db = new Promise((resolve, reject) => {
    const request = indexedDB.open('ueueu-audio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('samples', {keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function transaction(mode, run) {
    const connection = await db;
    return new Promise((resolve, reject) => {
      const tx=connection.transaction('samples',mode),request=run(tx.objectStore('samples'));
      tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  return {
    put:(id,name,data)=>transaction('readwrite',store=>store.put({id,name,data})),
    all:()=>transaction('readonly',store=>store.getAll()),
    clear:()=>transaction('readwrite',store=>store.clear())
  };
})();
