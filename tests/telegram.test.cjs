const test = require("node:test"),
  assert = require("node:assert/strict");
const { telegram } = require("../out/telegram.cjs");
test("only confirmed private recipient receives exact bank URL, never store or send before confirmation", async () => {
  let saved,
    updates = [],
    messages = [];
  const tg = telegram(
    () => saved,
    (v) => (saved = v),
    async (url, o) => {
      let result = { is_bot: true, username: "example_bot" };
      if (url.endsWith("/getUpdates")) result = updates;
      if (url.endsWith("/sendMessage")) {
        messages.push(JSON.parse(o.body));
        result = { message_id: 4, chat: { id: 123 } };
      }
      return { ok: true, json: async () => ({ ok: true, result }) };
    },
  );
  const token = "123456:" + "a".repeat(32),
    start = await tg.settings("tgStart", { token }),
    link = "https://pec.shaparak.ir/Pay?a=A%2Fb&b=2";
  assert.ok(start.url.endsWith(start.nonce));
  const order = { name: "علی رضایی", size: "165/65R13", qty: 2 };
  const message = {
    chat: { type: "group", id: 123 },
    from: { id: 123 },
    text: "/start " + start.nonce,
  };
  updates = [{ message }];
  assert.ok((await tg.settings("tgCheck", start)).error);
  message.chat.type = "private";
  message.from.id = 42;
  assert.ok((await tg.settings("tgCheck", start)).error);
  message.from.id = 123;
  const { candidate } = await tg.settings("tgCheck", start);
  assert.ok(candidate.includes("123"));
  assert.equal(await tg.send(link, order), false);
  assert.ok(
    (await tg.settings("tgConfirm", { ...start, candidate: "bad" })).error,
  );
  assert.equal(saved, undefined);
  await tg.settings("tgConfirm", { ...start, candidate });
  assert.deepEqual(await tg.settings("tgStatus", {}), {
    label: candidate,
    auto: false,
  });
  assert.equal(await tg.send(link, order), "manual");
  assert.equal(messages.length, 0);
  assert.equal(await tg.send(link, order, true), true);
  assert.equal(messages.length, 1);
  messages.length = 0;
  assert.equal(
    (await tg.settings("tgMode", { label: candidate, auto: true })).auto,
    true,
  );
  assert.equal(saved.auto, true);
  await assert.rejects(tg.send("https://pec.shaparak.ir.fake.com"));
  assert.equal(await tg.send(link, order), true);
  assert.deepEqual(messages, [
    {
      chat_id: 123,
      text:
        "نام سفارش‌دهنده: علی رضایی\nتعداد: ۲ حلقه\nسایز: 165/65R13\nلینک پرداخت\n" +
        link,
      link_preview_options: { is_disabled: true },
      protect_content: true,
    },
  ]);
  await tg.settings("tgMode", { label: candidate, auto: false });
  assert.equal(await tg.send(link, order), "manual");
  assert.equal(messages.length, 1);
  await tg.settings("tgOff", {});
  assert.equal(await tg.send(link, order), false);
  assert.ok((await tg.settings("tgConfirm", { ...start, candidate })).error);
});

test("three bots: preserve first, retry only unconfirmed, block stale recipients", async () => {
  const { recipients } = require("../out/telegram.cjs");
  let data = { token: "legacy", id: 1, label: "first", auto: true },
    nonce,
    id,
    fail = true;
  const calls = [];
  const tg = recipients(
    () => data,
    (x) => (data = x),
    async (url, opts) => {
      let result = { is_bot: true, username: "test_bot" };
      if (url.endsWith("getUpdates"))
        result = [
          {
            message: {
              from: { id },
              chat: { id, type: "private" },
              text: "/start " + nonce,
            },
          },
        ];
      if (url.endsWith("sendMessage")) {
        const n = JSON.parse(opts.body).chat_id;
        calls.push(n);
        if (n === 2 && fail) throw Error();
        result = { message_id: 9, chat: { id: n } };
      }
      return { ok: true, json: async () => ({ ok: true, result }) };
    },
  );
  for (id of [2, 3]) {
    const slot = id - 1;
    nonce = (
      await tg.settings("tgStart", {
        slot,
        token: "12345:" + String(id).repeat(30),
      })
    ).nonce;
    const { candidate } = await tg.settings("tgCheck", { slot, nonce });
    assert.equal(
      (await tg.settings("tgConfirm", { slot, nonce, candidate })).auto,
      true,
    );
  }
  assert.ok((await tg.settings("tgStart", { slot: 3 })).error);
  const { labels } = await tg.settings("tgList", {});
  const seen = new Set(),
    send = (manual) =>
      tg.send(
        "https://pec.shaparak.ir/Pay?a=1234567890123456",
        { name: "Test", qty: 2, size: "165/65R13" },
        manual,
        seen,
        labels,
      );
  await assert.rejects(send(false), /failed:2/);
  fail = false;
  assert.equal(await send(true), true);
  assert.deepEqual(calls, [1, 2, 3, 2]);
  await tg.settings("tgOff", { slot: 1 });
  await assert.rejects(send(true), /changed/);
  assert.equal(data[0].label, "first");
});
