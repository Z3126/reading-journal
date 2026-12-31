/* 阅读器云端同步与本机/云端合并的离线验收。
 * 用内存 localStorage、可控计时器和可控 API 请求验证：单飞合并、有限退避、
 * 关闭清理、暂存恢复，以及书架双向合并的幂等性。不需要浏览器或后端。
 */
const path = require("node:path");

let checks = 0;

function check(cond, message) {
  checks += 1;
  if (!cond) throw new Error("断言失败：" + message);
  console.log("  ✓ " + message);
}

function equal(actual, expected, message) {
  check(JSON.stringify(actual) === JSON.stringify(expected), message);
}

const storage = new Map();
const localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};
const timers = new Map();
let timerSeq = 0;
function fakeSetTimeout(fn, delay) {
  timerSeq += 1;
  timers.set(timerSeq, { fn: fn, delay: delay });
  return timerSeq;
}
function fakeClearTimeout(id) {
  timers.delete(id);
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function fireNextTimer() {
  const entry = timers.entries().next().value;
  if (!entry) return null;
  const id = entry[0];
  const timer = entry[1];
  timers.delete(id);
  timer.fn();
  await flush();
  return timer.delay;
}

const win = {
  localStorage: localStorage,
  setTimeout: fakeSetTimeout,
  clearTimeout: fakeClearTimeout,
};
global.window = win;
require(path.join(__dirname, "..", "js", "reader-progress.js"));
require(path.join(__dirname, "..", "js", "library-store.js"));

const { nextRetryDelay, MAX_RETRIES, OUTBOX_KEY } = win.YejianReaderProgress;
const { mergeCloudIntoLocal } = win.YejianLibraryStore;

function outbox() {
  return JSON.parse(localStorage.getItem(OUTBOX_KEY) || "{}");
}

function payload(location, percentage, updatedAt) {
  return { ebookId: "b1", location: location, percentage: percentage, updatedAt: updatedAt };
}

function makeHarness(options) {
  const opts = options || {};
  const calls = [];
  const deferred = [];
  const state = {
    readerOpen: true,
    currentBookId: "b1",
    activeProgress: { ebookId: "b1", location: "epubcfi(/6/2!/4/2)", percentage: 12, updatedAt: 0 },
    cloudProgress: new Map(),
    progressTimer: 0,
    cloudRetryTimer: 0,
    cloudSaveSeq: 0,
    cloudSaveInFlight: false,
    pendingCloudSave: null,
    cloudSaveAttempt: 0,
    cloudSaveSession: 0,
    notesRevision: 0,
    editingNoteId: null,
    currentNotes: [],
  };
  const nodes = { syncState: { textContent: "" } };
  const localProgress = new Map();
  const API = {
    getSession: () => ({ user: { username: "alice" } }),
    getProgress: () => Promise.resolve(opts.serverList || []),
    saveProgress: (ebookId, body) => {
      calls.push({ ebookId: ebookId, location: body.location, percentage: body.percentage });
      return new Promise((resolve, reject) => deferred.push({ resolve: resolve, reject: reject }));
    },
  };
  const ctx = {
    state: state,
    nodes: nodes,
    API: API,
    Library: {
      find: (id) => (["b1", "b2"].includes(id) ? { id: id } : null),
    },
    isCloudMode: () => true,
    normalizeProgress: (raw) => {
      if (!raw || typeof raw !== "object") return null;
      const bookId = String(raw.ebookId || "");
      if (!["b1", "b2"].includes(bookId)) return null;
      return {
        ebookId: bookId,
        location: String(raw.location || "").slice(0, 255),
        percentage: Math.max(0, Math.min(100, Number(raw.percentage) || 0)),
        updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
      };
    },
    normalizeLocation: (value) => String(value || "").slice(0, 255),
    normalizePercentage: (value) => Math.max(0, Math.min(100, Number(value) || 0)),
    readLocalProgress: () => new Map(localProgress),
    writeLocalProgress: (map) => {
      localProgress.clear();
      map.forEach((value, key) => localProgress.set(key, value));
      return true;
    },
    readLocalNotes: () => [],
    clearHighlights: () => {},
    renderNotes: () => {},
    updateNoteCount: () => {},
    applyHighlights: () => {},
  };
  return {
    state: state,
    nodes: nodes,
    ctx: ctx,
    API: API,
    calls: calls,
    deferred: deferred,
    localProgress: localProgress,
    progress: win.YejianReaderProgress.create(ctx),
  };
}

async function main() {
  console.log("\n[1] 云端书回流到本机书架的合并规则");
  const localBooks = [
    { id: "local-1", title: "书A", author: "甲", status: "read", rating: 5, note: "本地批注" },
    { id: "cloud-2", title: "书B", author: "乙", status: "want", rating: null, note: "旧" },
  ];
  const cloudBooks = [
    {
      id: "cloud-2",
      title: "书B",
      author: "乙",
      status: "reading",
      rating: null,
      note: "云端更新",
    },
    { id: "cloud-3", title: "书A", author: "甲", status: "want", rating: null, note: "" },
    { id: "cloud-4", title: "书C", author: "丙", status: "read", rating: 4, note: "" },
  ];
  const localBefore = JSON.stringify(localBooks);
  const merged = mergeCloudIntoLocal(localBooks, cloudBooks);
  check(
    merged.books.length === 3 && merged.added === 1 && merged.updated === 1 && merged.kept === 1,
    "同 id 用云端刷新、同书名同作者保留本机、云端独有书追加",
  );
  check(
    merged.books[0].note === "本地批注" &&
      merged.books[1].note === "云端更新" &&
      merged.books[2].id === "cloud-4",
    "本机独立记录的批注不被云端同书名记录覆盖",
  );
  check(JSON.stringify(localBooks) === localBefore, "合并是纯函数，不修改传入的数组与对象");
  const again = mergeCloudIntoLocal(merged.books, cloudBooks);
  check(
    JSON.stringify(again.books) === JSON.stringify(merged.books) &&
      again.added === 0 &&
      again.kept === 1 &&
      again.updated === 2,
    "同一批云端数据再合并一次结果不变（幂等、无重复）",
  );

  console.log("\n[2] 退避参数");
  equal(
    [1, 2, 3, 4, 5, 6, 7].map(nextRetryDelay),
    [1000, 2000, 4000, 8000, 16000, 30000, 30000],
    "重试间隔从 1 秒起指数增长并封顶 30 秒",
  );

  console.log("\n[3] 单飞合并：待提交只保留最新一次");
  localStorage.clear();
  const coalesce = makeHarness();
  coalesce.progress.queueCloudSave(payload("p1", 10, 100));
  check(coalesce.calls.length === 1 && coalesce.calls[0].location === "p1", "第一次提交立即发出");
  coalesce.progress.queueCloudSave(payload("p2", 20, 200));
  coalesce.progress.queueCloudSave(payload("p3", 30, 300));
  check(
    coalesce.calls.length === 1 &&
      coalesce.state.pendingCloudSave.payload.location === "p3" &&
      coalesce.state.cloudSaveChain === undefined,
    "在途期间的连续更新不并发发送，只保留最新待提交且不追加 Promise 链",
  );
  coalesce.deferred[0].resolve({ updatedAt: 100 });
  await flush();
  await flush();
  check(
    coalesce.calls.length === 2 && coalesce.calls[1].location === "p3",
    "在途请求完成后只补发最新的位置，跳过中间态",
  );
  check(coalesce.nodes.syncState.textContent === "正在同步…", "补发最新位置时状态显示正在同步");
  coalesce.deferred[1].resolve({ updatedAt: 300 });
  await flush();
  await flush();
  check(
    coalesce.calls.length === 2 &&
      coalesce.nodes.syncState.textContent === "已同步到云端" &&
      outbox()["alice|b1"] === undefined,
    "全部成功后状态为已同步且本机暂存清空",
  );
  check(timers.size === 0, "成功路径不留下任何计时器");

  console.log("\n[4] 失败退避：次数有上限，进度不丢");
  localStorage.clear();
  const retry = makeHarness();
  retry.progress.queueCloudSave(payload("r1", 40, 1000));
  const delays = [];
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    retry.deferred[retry.deferred.length - 1].reject(new Error("offline"));
    await flush();
    await flush();
    check(
      retry.nodes.syncState.textContent.includes("秒后重试") &&
        retry.nodes.syncState.textContent.includes("/" + MAX_RETRIES + " 次"),
      "第 " + attempt + " 次失败后显示退避提示（" + retry.nodes.syncState.textContent + "）",
    );
    delays.push(await fireNextTimer());
    check(retry.calls.length === attempt + 1, "退避计时结束后才发起第 " + attempt + " 次重试");
  }
  equal(delays, [1000, 2000, 4000, 8000], "重试间隔按 1s/2s/4s/8s 指数增长");
  retry.deferred[retry.deferred.length - 1].reject(new Error("offline"));
  await flush();
  await flush();
  check(retry.calls.length === 1 + MAX_RETRIES, "超过上限后不再发起请求");
  check(timers.size === 0, "重试次数用尽后没有遗留定时器");
  check(
    retry.nodes.syncState.textContent.includes("已保存在本机"),
    "重试用尽后明确提示已保存在本机、可稍后恢复",
  );
  check(
    outbox()["alice|b1"] && outbox()["alice|b1"].location === "r1",
    "失败期间的最新进度保留在本机暂存中",
  );
  retry.progress.queueCloudSave(payload("r2", 45, 2000));
  check(retry.calls.length === 1 + MAX_RETRIES + 1, "再次翻页产生新位置时重新开始同步");
  retry.deferred[retry.deferred.length - 1].resolve({ updatedAt: 2001 });
  await flush();
  await flush();
  check(
    retry.nodes.syncState.textContent === "已同步到云端" && outbox()["alice|b1"] === undefined,
    "恢复同步成功后清掉本机暂存",
  );

  console.log("\n[5] 关闭阅读器：清理计时器，旧请求的结果不再改写状态");
  localStorage.clear();
  const closer = makeHarness();
  closer.progress.queueCloudSave(payload("c1", 50, 3000));
  closer.deferred[0].reject(new Error("offline"));
  await flush();
  await flush();
  check(timers.size === 1, "失败后原本有一个等待中的重试计时器");
  closer.progress.resetProgressSync();
  check(
    timers.size === 0 &&
      closer.state.pendingCloudSave === null &&
      closer.state.cloudSaveInFlight === false,
    "关闭清理会取消重试计时并清空待提交、允许下一次会话立即发送",
  );
  closer.nodes.syncState.textContent = "阅读器已关闭";
  closer.progress.queueCloudSave(payload("c2", 55, 4000));
  check(timers.size === 0, "重新开始同步不会复用已取消的计时器");
  closer.deferred[1].resolve({ updatedAt: 4001 });
  await flush();
  await flush();
  check(
    closer.calls.length === 2 && closer.nodes.syncState.textContent === "已同步到云端",
    "新会话的请求完成后正常更新状态",
  );
  const stale = makeHarness();
  stale.progress.queueCloudSave(payload("s1", 10, 100));
  stale.progress.resetProgressSync();
  stale.nodes.syncState.textContent = "阅读器已关闭";
  stale.deferred[0].resolve({ updatedAt: 101 });
  await flush();
  await flush();
  check(
    stale.nodes.syncState.textContent === "阅读器已关闭" && timers.size === 0,
    "关闭后才返回的旧请求结果不会改写界面状态或排计时器",
  );

  console.log("\n[6] 离线期间的本机暂存：下次打开时按时间取新并回流");
  localStorage.clear();
  const recover = makeHarness({
    serverList: [{ ebookId: "b1", location: "server-old", percentage: 5, updatedAt: 1000 }],
  });
  localStorage.setItem(
    OUTBOX_KEY,
    JSON.stringify({
      "alice|b1": { ebookId: "b1", location: "local-newer", percentage: 60, updatedAt: 5000 },
      "bob|b1": { ebookId: "b1", location: "bob-progress", percentage: 70, updatedAt: 6000 },
    }),
  );
  const recovered = await recover.progress.loadProgressFor("b1");
  check(
    recovered.location === "local-newer" &&
      recover.calls.length === 1 &&
      recover.calls[0].location === "local-newer",
    "本机暂存比云端新时先用它续读并重新提交，且不读取其他账号的暂存",
  );
  recover.deferred[0].resolve({ updatedAt: 5001 });
  await flush();
  await flush();
  check(
    outbox()["alice|b1"] === undefined && outbox()["bob|b1"] !== undefined,
    "恢复提交成功后只清掉当前账号的暂存",
  );
  const serverNewer = makeHarness({
    serverList: [{ ebookId: "b1", location: "server-new", percentage: 80, updatedAt: 9000 }],
  });
  localStorage.setItem(
    OUTBOX_KEY,
    JSON.stringify({
      "alice|b1": { ebookId: "b1", location: "local-old", percentage: 10, updatedAt: 100 },
    }),
  );
  const fromServer = await serverNewer.progress.loadProgressFor("b1");
  check(
    fromServer.location === "server-new" &&
      serverNewer.calls.length === 0 &&
      outbox()["alice|b1"] === undefined,
    "云端进度更新时采用云端并丢弃过期暂存",
  );

  console.log("\n[7] 登录过期：停止云端重试，位置留在本机并待同账号恢复");
  localStorage.clear();
  const expired = makeHarness();
  expired.state.activeProgress = {
    ebookId: "b1",
    location: "local-pos",
    percentage: 33,
    updatedAt: 0,
  };
  expired.progress.queueCloudSave(payload("cloud-pos", 10, 100));
  expired.deferred[0].reject(new Error("offline"));
  await flush();
  await flush();
  check(timers.size === 1, "过期前有一个等待中的云端重试");
  expired.ctx.isCloudMode = () => false;
  expired.progress.handleUnauthorized();
  check(timers.size === 0, "登录过期切回本机后不保留云端重试计时器");
  check(
    expired.localProgress.get("b1").location === "local-pos" &&
      expired.nodes.syncState.textContent === "已保存到本机",
    "切回本机时把当前位置写入本机进度",
  );
  check(
    outbox()["alice|b1"] && outbox()["alice|b1"].location === "local-pos",
    "同时记入该账号的待同步暂存，下次登录打开可恢复",
  );

  console.log("\n阅读器同步与合并验收通过：共 " + checks + " 项断言。");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
