export const TOPIC_LABELS = [
  ["ai-ml", "AI / ML"],
  ["web3", "Web3"],
  ["web", "Web / full-stack"],
  ["data", "Data"],
  ["hardware", "IoT / hardware"],
  ["security", "Cybersecurity"],
  ["design", "Design"],
  ["beginner", "Beginner friendly"],
];

export function fromApi(res) {
  return {
    prefs: res.prefs,
    email: res.contact.email ?? "",
    emailLocked: res.contact.emailLocked,
    phone: res.contact.phone ?? "",
    callmebotKey: "",
    hasCallmebotKey: res.contact.hasCallmebotKey,
    discordWebhook: "",
    discordWebhookSet: res.contact.discordWebhookSet,
    clearDiscordWebhook: false,
  };
}

export function resolveCity(city, places) {
  if (places.length === 0 || places.some((p) => p.key === city)) return city;
  return places[0].key;
}

export function toPayload(form, places = []) {
  const contact = { phone: form.phone.trim() };
  if (!form.emailLocked) contact.email = form.email.trim();
  const key = form.callmebotKey.trim();
  if (key !== "") contact.callmebotKey = key;
  const hook = form.discordWebhook.trim();
  if (hook !== "") contact.discordWebhook = hook;
  else if (form.clearDiscordWebhook) contact.discordWebhook = "";
  return { prefs: { ...form.prefs, homeCity: resolveCity(form.prefs.homeCity, places) }, contact };
}

export function toggle(list, item, on, order) {
  const set = new Set(list);
  if (on) set.add(item);
  else set.delete(item);
  return order.filter((o) => set.has(o));
}
