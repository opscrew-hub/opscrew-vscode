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
  const chosen = q.kind === "single-select" && q.options.find((option) => option.value === value);
  if (chosen?.terminal)
    throw Error("OpsCrew asks for this provider's server details in a terminal. Choose Interview in terminal.");
  if (chosen) return value;
  throw Error("Choose an available option to continue.");
}
// Which questions apply to the answers so far: a question with `when` only for the answers it
// names (an own server's, a Portainer's, a cluster's or a hosting account's follow-ups), the DNS
// question only with a domain, whether the server is reachable only when it is not at home, how it
// serves the site only when it is reachable and the domain is on Cloudflare (OpsCrew accepts one
// answer otherwise), Portainer's port only behind the user's own proxy, and a cluster's Ingress
// only without a tunnel.
function applicable(questions, answers) {
  return questions.filter(
    (q) =>
      (!q.when || Object.entries(q.when).every(([id, value]) => answers[id] === value)) &&
      (!q.skipFor || !q.skipFor.includes(answers.provider)) &&
      (!q.providers || q.providers.includes(answers.provider)) &&
      (!q.advanced || answers.customizeAdvanced === true) &&
      (q.id !== "dnsProvider" || !!answers.domain) &&
      (q.id !== "server.reachable" || answers["server.home"] !== true) &&
      (q.id !== "server.serve" ||
        (!!answers.domain &&
          answers.dnsProvider === "cloudflare" &&
          (answers["server.home"] === true || answers["server.reachable"] !== false))) &&
      (!["kubernetes.ingressClassName", "kubernetes.tlsSecretName"].includes(q.id) || answers["kubernetes.web"] !== "tunnel") &&
      (q.id !== "portainer.port" || answers["portainer.web"] === "proxy"),
  );
}
if (typeof module !== "undefined") module.exports = { checkAnswer, applicable };
