// pnpm verify:book [Vite dist/public] [expected app-release version] (requires agent-browser and Chrome)
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { once } from "node:events";
import { access, readFile, realpath } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const assets = path.resolve(process.argv[2] ?? path.join(root, "dist/public"));
await access(path.join(assets, "index.html"));
const manifest = JSON.parse(await readFile(path.join(assets, "app-release.json"), "utf8"));
assert.ok(typeof manifest.version === "string" && manifest.version.trim(), "Missing app-release build ID");
if (process.argv[3]) assert.equal(manifest.version, process.argv[3], "Candidate differs from the requested build");
const session = "book-edition-" + process.pid;
const chrome =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
function browser(...args) {
  return execFileSync("agent-browser", ["--session", session, ...args], {
    encoding: "utf8",
    timeout: 30000,
  }).trim();
}
const check = expression => browser("wait", "--fn", expression);
const click = selector => browser("click", selector);
const button = name =>
  browser("find", "role", "button", "click", "--name", name, "--exact");
function cardButton(selector, name) {
  const buttons = selector + " button";
  const indexExpression = `Array.from(document.querySelectorAll(${JSON.stringify(buttons)})).findIndex(b => b.textContent.trim() === ${JSON.stringify(name)})`;
  check(`(${indexExpression}) >= 0`);
  const index = browser("eval", indexExpression);
  browser("eval", `document.querySelectorAll(${JSON.stringify(buttons)})[${index}].scrollIntoView({block:"center",inline:"center",behavior:"instant"})`);
  browser("find","nth",index,buttons,"click");
}
function version(name) {
  browser("wait", '[aria-label="查看稿件版本"]');
  click('[aria-label="查看稿件版本"]');
  browser("wait", '[role="option"]');
  const option = browser("snapshot", "-i").split("\n").find(line => line.includes('option "') && line.includes(name));
  assert.ok(option, "Missing manuscript option: " + name);
  click("@" + option.match(/ref=(e\d+)/)[1]);
}
const visibleHistory =
  "document.querySelector('article[aria-label=\"分镜版 V1\"]')";
const edited = "桌上放着一只白茶杯。";
const originalText = "桌上放着茶杯。";
const cup = '[data-storyboard-field="working-two"]';
const pageField = '[aria-label="03 图片要求"]';
const values =
  "Array.from(document.querySelectorAll('[aria-label=\"书正文\"] textarea'), t => t.value)";
const fixture = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/fixtures/book-edition-server.ts", assets],
  {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "test" },
  }
);
let diagnostic = "";
fixture.stderr.on("data", chunk => {
  diagnostic = (diagnostic + chunk).slice(-3000);
});
const closed = once(fixture, "close");
let startedBrowser = false;
try {
  const lines = createInterface({ input: fixture.stdout });
  const startup = setTimeout(() => fixture.kill("SIGTERM"), 30000);
  let base;
  try {
    for await (const line of lines) {
      if (line.startsWith("EDITION_QA ")) {
        base = line.slice("EDITION_QA ".length);
        break;
      }
    }
  } finally {
    clearTimeout(startup);
  }
  assert.match(base ?? "", /^http:\/\/127\.0\.0\.1:\d+$/, diagnostic);
  const state = async () => (await fetch(base + "/qa-state")).json();
  const seed = await state();
  const url =
    base +
    "/editing?storyId=" +
    seed.storyId +
    "&chapterId=" +
    seed.chapterId +
    "&view=video";
  const sourceDir = await realpath(root);
  const git = spawnSync("git", ["rev-parse","--show-toplevel"], {cwd:sourceDir,encoding:"utf8"});
  const checkout = git.status === 0 && (await realpath(git.stdout.trim())) === sourceDir;
  console.log("Book QA environment", JSON.stringify({
    sourceDir, assets, url, release:manifest.version,
    ...(checkout && {gitHead:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),
      dirty:Boolean(execFileSync("git",["status","--porcelain","-unormal"],{cwd:root,encoding:"utf8"}).trim())}),
  }));
  async function checkBuild() {
    const response = await fetch(base + "/app-release.json", {cache:"no-store"});
    assert.ok(response.ok, "The editor did not serve a release manifest");
    assert.equal((await response.json()).version, manifest.version, "Served build differs from the candidate");
    const tab = JSON.parse(browser("--json","eval",`document.querySelector('meta[name="app-release"]')?.content ?? ""`));
    assert.equal(tab.data.result, manifest.version, "Open editor tab differs from the candidate");
  }
  startedBrowser = true;
  browser(
    ...(existsSync(chrome) ? ["--executable-path", chrome] : []),
    "--allowed-domains",
    "127.0.0.1",
    "open",
    url
  );
  if (browser("get", "url") === "about:blank") browser("open", url);
  await checkBuild();
  check(
    "location.pathname === '/editing' && !!document.querySelector('#root')"
  );
  browser(
    "eval",
    "localStorage.setItem(" +
      JSON.stringify("dt:warehouse-renders:" + seed.userId) +
      "," +
      JSON.stringify(JSON.stringify([seed.job])) +
      ")"
  );
  browser("reload");
  // First-run onboarding can appear after the editor mounts. Dismiss it through its normal controls.
  check(`(() => {
    const dismiss = document.querySelector('[aria-label="暂时跳过资料设置"],[data-testid="studio-tour-skip"]');
    if (dismiss) { dismiss.click(); return false; }
    return !!localStorage.getItem("dt:studioTourSeen:${seed.userId}") && !!document.querySelector('${cup}') && !document.querySelector('[role="dialog"]');
  })()`);
  browser("open",base+"/editing?storyId="+seed.storyId+"&chapterId="+seed.ordinaryChapterId);
  version("文字版 · 当前工作稿");
  const dialog = '[role="dialog"]';
  const illustration = '[data-book-inline-image="i"]';
  browser("wait",illustration);
  click(illustration);
  const brief = "根据正文生成一张插图，让窗边的晨光柔和一些";
  click('[aria-label="消息输入框"]');
  browser("keyboard","inserttext",brief);
  click('button[aria-label="发送"]');
  cardButton('article[aria-label*="正文插图"][aria-label*="待确认"]',"打开方案与参数");
  browser("select",dialog+" select","midjourney");
  browser("find","text","已带入的想法","click","--exact");
  check(`(() => {
    const panel = document.querySelector('${dialog}');
    return panel?.innerText.includes("修复师在室内的长桌上托起一只青瓷碗。") &&
      panel.innerText.includes("${brief}") && panel.innerText.includes("画面提炼按用量结算") &&
      !/黄旗|给名册盖章/u.test(panel.innerText);
  })()`);
  button("暂时收起");
  const illustrationQuote = await state();
  assert.equal(illustrationQuote.holds,0);
  assert.equal(illustrationQuote.attempts,0);
  assert.deepEqual(illustrationQuote.outbound,[]);
  assert.ok(!illustrationQuote.mutations.includes("bookMedia.generateComposition"));
  console.log("PASS selecting one of two identical illustrations quotes only its linked paragraph with the author's feedback and no order");
  browser("open",url);
  browser("wait", 'button[aria-label="查看稿件版本"]');
  button("剪辑与预览");
  check(`document.querySelector('${pageField}')?.value === '${originalText}'`);
  click(pageField);
  check(
    `!!document.querySelector('${cup}') && !!document.activeElement.dataset.storyboardField`
  );
  assert.equal(
    JSON.parse(
      browser("eval", "document.activeElement.dataset.storyboardField")
    ),
    "working-two",
    "视频入口应定位茶杯的第 2 张"
  );
  const oldVersion = "分镜版 V1 旧稿花瓶",
    workingVersion = "分镜版 · 全片工作稿";
  version(oldVersion);
  check(
    `${visibleHistory}?.textContent.includes("窗边摆着花瓶。") && !${visibleHistory}.querySelector("textarea")`
  );
  version(workingVersion);
  check(`document.querySelector('${cup}')?.value === '画面｜第2张：${originalText}'`);
  click(cup);
  browser("eval", `document.querySelector('${cup}').select()`);
  check(`document.activeElement.selectionEnd - document.activeElement.selectionStart === document.activeElement.value.length`);
  browser("keyboard", "inserttext", "画面｜第2张：" + edited);
  browser("press", "Tab");
  for (let i = 0; i < 100 && !(await state()).body.includes(edited); i++)
    await delay(100);
  const saved = await state();
  assert.equal(
    saved.body,
    seed.body.replace(originalText, edited),
    "only the selected picture may change"
  );
  assert.equal(saved.history, seed.history);
  assert.deepEqual(saved.receipt, seed.receipt);
  button("显示书");
  check(`${values}.includes("${edited}")`);
  browser("reload");
  check(
    `${values}.includes("${edited}") && ${values}.includes("窗台上的画轴。")`
  );
  console.log(
    "PASS video source, one-field save and read-back from the book editor"
  );

  button("对比与记录");
  click('[aria-label="版本列表"] li button');
  check(`document.querySelector('[aria-label="旧稿文字"]')?.textContent.includes("${originalText}") &&
    Array.from(document.querySelectorAll('[aria-label="当前版本编辑"] textarea'), el=>el.value).some(value=>value.includes("${edited}"))`);
  button("结束对比");

  version(oldVersion);
  check(`${visibleHistory}?.textContent.includes("窗边摆着花瓶。")`);
  button("打开对比");
  check(`document.querySelector('article[aria-label="所选稿件"]')?.textContent.includes("窗边摆着花瓶。") &&
    document.querySelector('article[aria-label="对照稿件"]')?.textContent.includes("${edited}")`);
  browser("press", "Escape");
  version("文字版 · 当前工作稿");
  check(`${values}.includes("美术馆今天开门。")`);
  console.log(
    "PASS read-only history, comparison with the working edition and ordinary prose editor"
  );

  async function quote() {
    const previousQuotes = (await state()).quotes.length;
    button("打开仓库");
    browser("find", "role", "button", "click", "--name", "全部图片");
    cardButton('article[data-render-state="failed"][aria-label^="第 03 镜"]', "重新渲染");
    const dialog = "document.querySelector('[role=\"dialog\"]')";
    check(`${dialog}?.textContent.includes("连续性参考 #${seed.referenceId}")`);
    browser("find", "text", "查看图位与原单", "click", "--exact");
    check(`${dialog}.innerText.includes("${seed.originalId}") && ${dialog}.innerText.includes("working-two") &&
      ${dialog}.innerText.includes("当前工作稿 · 开馆") && ${dialog}.innerText.includes("原单画面 · ${originalText}") &&
      ${dialog}.innerText.includes("${edited}") && !${dialog}.innerText.includes("花瓶")`);
    browser("select", '[role="dialog"] select', "302");
    check(`${dialog}.textContent.includes("预计生成")`);
    for (let i = 0; i < 100 && (await state()).quotes.length === previousQuotes; i++) await delay(100);
    assert.ok((await state()).quotes.length > previousQuotes, "the opened card must load its original order");
    button("关闭");
    button("收起素材仓库");
  }
  version("分镜版 · 当前工作稿");
  check(`${values}.includes("${edited}")`);
  await quote();
  version(oldVersion);
  check(`${visibleHistory}?.textContent.includes("窗边摆着花瓶。")`);
  await quote();
  const after = await state();
  assert.ok(
    after.quotes.length >= 2,
    "reopen the original order from each edition"
  );
  const target = {
    storyId: seed.storyId,
    chapterId: seed.chapterId,
    moduleId: "working-two",
    attempt: { requestId: seed.requestId },
  };
  for (const input of after.quotes) assert.deepEqual(input, target);
  const bad = new URL("/api/trpc/storyAgent.bookPictureRetryBasis", base);
  bad.searchParams.set(
    "input",
    JSON.stringify({ json: { ...target, moduleId: "working-one" } })
  );
  const mismatch = await fetch(bad);
  assert.equal(
    mismatch.ok,
    false,
    "a receipt from the other real picture must not yield a quote"
  );
  assert.match(await mismatch.text(), /原单与当前图位不一致/);
  const end = await state();
  assert.equal(end.body, saved.body);
  assert.equal(end.history, seed.history);
  assert.deepEqual(end.receipt, seed.receipt);
  assert.equal(end.holds, 0);
  assert.equal(end.attempts, 0);
  assert.deepEqual(end.outbound, []);
  assert.ok(!end.mutations.includes("storyAgent.generateForMobile"));
  console.log(
    "PASS working and historical warehouse views quote the original slot, swapped slot rejected, zero provider attempts and holds"
  );
  version("单镜青瓷碗");
  check(`${values}.includes("柜中摆着青瓷碗。")`);
  click('[aria-label="消息输入框"]');
  browser("keyboard", "inserttext", "生成第03镜第2张图");
  click('button[aria-label="发送"]');
  check(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const content = dialog && [dialog.innerText, ...Array.from(dialog.querySelectorAll('textarea'), el => el.value)].join(" ");
    return content?.includes("柜中摆着青瓷碗。") && !content.includes("白茶杯");
  })()`);
  for (let i = 0; i < 100 && (await state()).visualInputs.length === end.visualInputs.length; i++)
    await delay(100);
  const prepared = await state();
  const requests = prepared.visualInputs.slice(end.visualInputs.length);
  assert.ok(requests.length, "the preparation dialog must request the displayed picture");
  for (const input of requests)
    assert.deepEqual(input, {storyId: seed.storyId, chapterId: seed.alternateId, moduleId: "alternate-two"});
  browser("press", "Escape");
  check(`!document.querySelector('[role="dialog"]')`);
  console.log("PASS chat prepares the standalone picture and requests its visual basis");
  function stagePicture() {
    button("打开仓库");
    browser("find", "role", "button", "click", "--name", "全部图片");
    click('[aria-label*="加进对话框"]');
    if (browser("snapshot", "-i").includes("收起素材仓库")) button("收起素材仓库");
    click('[aria-label="消息输入框"]');
    browser("press", "End");
    browser("keyboard", "inserttext", "放进第03镜第2张");
  }
  stagePicture();
  click('button[aria-label="发送"]');
  for (let i=0; i<100; i++) {
    const current = await state();
    if (current.body !== end.body || current.alternateBody !== seed.alternateBody) break;
    await delay(100);
  }
  const placed = await state();
  assert.equal(placed.body,end.body,"inserting into the standalone shot must preserve the full manuscript");
  assert.equal(placed.alternateBody, seed.alternateBody + "\n![图片](/uploads/edition-catalog.png)");
  assert.equal(placed.alternateVersion, seed.alternateVersion + 1);
  assert.equal(placed.history,seed.history);
  assert.deepEqual(placed.receipt, seed.receipt);
  assert.deepEqual(placed.outbound, []);
  assert.ok(!placed.mutations.includes("storyAgent.generateForMobile"));
  assert.equal(placed.holds,0);
  assert.equal(placed.attempts,0);
  console.log("PASS chat placement follows the displayed standalone shot instead of the same number in the full manuscript");

  browser("reload");
  check(`${values}.includes("柜中摆着青瓷碗。") && !!document.querySelector('[aria-label="书正文"] img[src*="edition-catalog.png"]')`);
  stagePicture();
  // A second client withdraws the image and edits the caption while the first still displays the original.
  const newerBody = seed.alternateBody.replace("柜中摆着青瓷碗。", "作者改为一只木碗。") + "\n此处暂不放图。";
  const externalSave = await fetch(base + "/api/trpc/chapters.save", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({json: {chapterId: seed.alternateId, expectedVersion: placed.alternateVersion, body: newerBody}}),
  });
  assert.equal(externalSave.status, 200, await externalSave.text());
  check(`${values}.includes("柜中摆着青瓷碗。")`);
  click('button[aria-label="发送"]');
  check(`/镜头或用图已有更新|稿件或图位已变化|完成当前保存或版本核对|章节已有新版本/.test(document.body.innerText)`);
  const stale = await state();
  assert.equal(stale.alternateBody, newerBody);
  assert.equal(stale.alternateVersion, placed.alternateVersion + 1);
  assert.equal(stale.body, saved.body);
  assert.equal(stale.history, seed.history);
  assert.deepEqual(stale.outbound, []);
  assert.equal(stale.holds, 0);
  assert.equal(stale.attempts, 0);
  console.log("PASS the stale chat shows a conflict and preserves the second client's edit and image withdrawal");
  browser("open",base+"/editing?storyId="+seed.storyId+"&chapterId="+seed.ordinaryChapterId);
  version("文字版 · 当前工作稿");
  check(`${values}.includes("美术馆今天开门。")`);
  function verifyRetry(selector, origin, label = "重新渲染") {
    cardButton(selector, label);
    check(`document.querySelector('${dialog}')?.innerText.includes("${origin}")`);
    browser("fill", dialog + " textarea", "窗边多一些晨光");
    browser("select", dialog + " select", "gpt");
    if (origin === "美术馆今天开门。") {
      check(`document.querySelector('${dialog}').innerText.includes("原参考图缺失") &&
        Array.from(document.querySelectorAll('${dialog} button')).some(b=>b.textContent.includes("确认重新渲染") && b.disabled)`);
      click(dialog + ' input[type="checkbox"]');
    }
    check(`document.querySelector('${dialog}').innerText.includes("预计生成") &&
      Array.from(document.querySelectorAll('${dialog} button')).some(b=>b.textContent.includes("确认重新渲染") && !b.disabled)`);
    const price = browser("eval", `Array.from(document.querySelectorAll('${dialog} p')).find(p=>p.innerText.includes("预计生成")).innerText`);
    button("关闭");
    return price;
  }
  const proseQuote = verifyRetry('article[aria-label*="正文插图"]', "美术馆今天开门。", "换模型重新渲染");
  function checkReceipt(selector) {
    check(`Array.from(document.querySelectorAll(${JSON.stringify(selector+" button")})).some(b=>b.textContent.trim()==="查看进度")`);
    assert.equal(browser("eval",`Array.from(document.querySelectorAll(${JSON.stringify(selector+" button")})).some(b=>b.textContent.includes("重新渲染"))`),"false");
    cardButton(selector,"查看进度");
    check(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(el=>el.innerText.includes("已查询原任务"))`);
  }
  checkReceipt('article[aria-label*="正文插图"][aria-label*="V2"]');
  button("打开仓库");
  assert.equal(verifyRetry('article[data-render-state][aria-label^="图像 V1"]', "美术馆今天开门。"), proseQuote);
  checkReceipt('article[data-render-state="unknown"][aria-label^="图像 V2"]');
  checkReceipt('article[data-render-state="unknown"][aria-label^="V4 · 第 02 镜"]');
  const archiveQuote = verifyRetry('article[data-render-state][aria-label^="V4"]', "旧展厅的一盏铜灯");
  button("收起素材仓库");
  browser("open",url);
  browser("wait", 'button[aria-label="查看稿件版本"]');
  button("剪辑与预览");
  assert.equal(verifyRetry('[aria-label="镜头示意图"] article', "旧展厅的一盏铜灯"), archiveQuote);
  checkReceipt('[aria-label="镜头示意图"] article:nth-of-type(2)');
  const closedQuotes = await state();
  assert.deepEqual(closedQuotes.receipt,seed.receipt);
  assert.equal(closedQuotes.alternateBody,newerBody);
  assert.equal(closedQuotes.holds,0);
  assert.equal(closedQuotes.attempts,0);
  assert.deepEqual(closedQuotes.outbound,[]);
  assert.ok(!closedQuotes.mutations.some(op=>["bookMedia.generateComposition","artSystems.retryArchivedPreview"].includes(op)));
  console.log("PASS chat and warehouse quote the same two original orders, require a missing-reference choice, and cancel without submitting");

  // Advance the disposable server after the editor has loaded. The old tab must keep its draft.
  click(pageField);
  check(`document.querySelector('${cup}')?.value.includes("${edited}")`);
  await checkBuild();
  const tabs = JSON.parse(browser("--json", "tab", "list")).data.tabs;
  const editorTab = tabs.find(tab => tab.active);
  assert.ok(editorTab, "The open editor tab must be identifiable");
  browser("tab", "new", "about:blank");
  const advanced = await fetch(base + "/qa-release/advance", { method: "POST" });
  assert.ok(advanced.ok, "The disposable server could not advance its release");
  const nextVersion = (await advanced.json()).version;
  assert.notEqual(nextVersion, manifest.version);
  browser("tab", editorTab.tabId);
  check('document.visibilityState === "visible"');
  check('Array.from(document.querySelectorAll("a")).some(a => a.textContent.includes("保留草稿，打开新版"))');
  const draft = "画面｜第2张：窗边多一只木杯。";
  click(cup);
  browser("eval", `document.querySelector('${cup}').select()`);
  browser("keyboard", "inserttext", draft);
  browser("press", "Tab");
  check(`Array.from(document.querySelectorAll('[role="alert"]')).some(el =>
    el.textContent.includes("尚未提交这次修改") && el.textContent.includes("重试保存"))`);
  assert.equal(JSON.parse(browser("eval", `document.querySelector('${cup}').value`)), draft);
  const blockedSave = await state();
  assert.equal(blockedSave.body, closedQuotes.body);
  const saves = ops => ops.filter(op => op === "chapters.save");
  assert.deepEqual(saves(blockedSave.mutations), saves(closedQuotes.mutations));
  assert.equal(blockedSave.attempts, 0);
  assert.equal(blockedSave.holds, 0);
  assert.deepEqual(blockedSave.outbound, []);
  console.log("PASS an older tab retains the draft and blocks its chapter save before sending it");
  console.log("Book QA complete", JSON.stringify({release:manifest.version, url:base+"/editing",
    providerAttempts:blockedSave.attempts, holds:blockedSave.holds}));


} catch (error) {
  if (startedBrowser) {
    try {
      console.error(
        browser("get", "url"),
        browser("eval", "Array.from(document.querySelectorAll('article[data-render-state], [aria-label=镜头示意图], [role=dialog]'), el=>[el.getAttribute('aria-label'),el.innerText.slice(0,300)])"),
        browser("snapshot").slice(-3200),
        diagnostic
      );
    } catch {
      /* startup failure */
    }
  }
  throw error;
} finally {
  if (startedBrowser) {
    try {
      browser("close");
    } catch {
      /* fixture still needs cleanup */
    }
  }
  if (fixture.exitCode === null) fixture.kill("SIGTERM");
  await closed;
}
