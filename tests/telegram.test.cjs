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
