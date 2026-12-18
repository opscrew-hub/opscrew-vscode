"use strict";
// Shared by the sidebar and the host. The host always validates again before writing.
function checkAnswer(q, value) {
  if (q.kind === "text") {
    if ((value === undefined || value === "") && !q.required) return "";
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
function applicable(questions, answers) {
  return questions.filter((q) => q.id !== "dnsProvider" || !!answers.domain);
}
if (typeof module !== "undefined") module.exports = { checkAnswer, applicable };
