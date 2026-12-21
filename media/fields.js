"use strict";
// Shared by the sidebar and the host. The host always validates again before writing, and OpsCrew
// validates every answer once more when it saves them.
function checkAnswer(q, value) {
  if (q.kind === "text") {
    if ((value === undefined || value === "") && !q.required) return "";
    if (q.format === "line") {
      if (typeof value !== "string" || !value.trim() || value.length > 500 || /[\x00-\x1f\x7f]/.test(value))
        throw Error("Enter an answer on one line.");
      return value.trim();
    }
    if (
      typeof value !== "string" ||
      value.length > 253 ||
      !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(value)
    )
      throw Error("Use a domain such as app.example.com without a protocol, port or path.");
    return value.toLowerCase();
  }
  if (q.kind === "money") {
    if (
      !Number.isFinite(value?.amount) ||
      value.amount <= 0 ||
      !["EUR", "USD"].includes(value.currency)
    )
      throw Error("Enter a monthly budget above zero in EUR or USD.");
    return { amount: value.amount, currency: value.currency };
  }
  if (q.kind === "confirm" && typeof value === "boolean") return value;
  if (q.kind === "single-select" && q.options.some((option) => option.value === value))
    return value;
  throw Error("Choose an available option to continue.");
}
// Which questions apply to the answers so far: a question with `when` only for the answers it
// names (an own server's, a Portainer's or a hosting account's follow-ups), the DNS question only
// with a domain, whether the server is reachable only when it is not at home, and Portainer's
// port only behind the user's own proxy.
function applicable(questions, answers) {
  return questions.filter(
    (q) =>
      (!q.when || Object.entries(q.when).every(([id, value]) => answers[id] === value)) &&
      (!q.skipFor || !q.skipFor.includes(answers.provider)) &&
      (!q.providers || q.providers.includes(answers.provider)) &&
      (!q.advanced || answers.customizeAdvanced === true) &&
      (q.id !== "dnsProvider" || !!answers.domain) &&
      (q.id !== "server.reachable" || answers["server.home"] !== true) &&
      (q.id !== "portainer.port" || answers["portainer.web"] === "proxy"),
  );
}
if (typeof module !== "undefined") module.exports = { checkAnswer, applicable };
