"use strict";
// Only keep an active draft in memory. Never put user answers into webview state.
let wizard;
function resetInterview() {
  wizard = undefined;
}
function renderInterview(panel) {
  const { questions, id, prefilled } = panel;
  if (wizard?.id !== id) {
    const initial = questions.map((q) => [q.id, q.default ?? (q.kind === "text" ? "" : undefined)]);
    wizard = { id, values: Object.fromEntries(initial), index: 0, edited: new Set() };
  }
  const { values, edited, index } = wizard;
  const visible = applicable(questions, values);
  const field = visible[index];
  const area = el("section", "interview");
  const scope = data.project + " / " + (data.app === "." ? "Main app" : data.app);
  area.append(row(el("strong", "", scope), el("span", "tag", data.sample ? "Sample" : "Shared")));
  area.append(
    el(
      "p",
      "caption",
      data.sample
        ? "Try the workflow without writing any files."
        : panel.destination + " · Shared across environments",
    ),
  );
  const title = el("h1", "", field ? field.prompt : "Review requirements");
  title.tabIndex = -1;
  function go(i, edit = false) {
    wizard.index = i;
    wizard.editing = edit;
    render();
  }
  const close = button(panel.blocked ? "Close interview" : "Cancel", "cancelInterview", "text");
  const terminal = button(
    "Interview in terminal",
    () => send("run", { value: "interview" }),
    "text",
  );
  const source = (q) =>
    edited.has(q.id)
      ? "Your answer"
      : q.default === undefined || values[q.id] === undefined
        ? ""
        : prefilled &&
            (q.id !== "dnsProvider" || questions.find((item) => item.id === "domain")?.default)
          ? "Saved default"
          : "Suggested";
  const format = (q, v) => {
    if (v === undefined || v === "") return q.id === "domain" ? "Decide later" : "Left empty";
    if (q.kind === "money") return v.amount + " " + v.currency;
    if (q.kind === "confirm") return v ? "Yes" : "No";
    return q.options?.find((o) => o.value === v)?.label || v;
  };
  if (!field) {
    area.append(
      title,
      el(
        "p",
        "",
        data.sample
          ? "Select an answer to edit it."
          : "Select an answer to edit it. Saving updates shared requirements only. No deployment starts.",
      ),
    );
    if (!data.sample && !questions.some((q) => q.id === "encryptData"))
      area.append(
        el(
          "p",
          "caption",
          "This build does not include encryption in its question list. Use the terminal interview to review or change that setting.",
        ),
      );
    const summary = el("div", "answers");
    for (const [i, q] of visible.entries()) {
      const value = format(q, values[q.id]);
      const line = button(q.prompt, () => go(i, true), "answer");
      line.setAttribute("aria-label", "Edit " + q.prompt + " " + value);
      const body = el("span");
      const previous = prefilled && q.default !== undefined && format(q, q.default) !== value;
      body.append(el("small", "", q.prompt), el("strong", "", value));
      if (
        previous &&
        (q.id !== "dnsProvider" || questions.find((item) => item.id === "domain")?.default)
      )
        body.append(el("small", "", "Previously " + format(q, q.default)));
      line.replaceChildren(body, icon("right"));
      line.disabled ||= !!panel.blocked;
      summary.append(line);
    }
    area.append(summary);
    if (!panel.blocked)
      area.append(
        button(
          data.sample ? "Finish sample" : "Save requirements",
          () => {
            const answers = Object.fromEntries(visible.map((q) => [q.id, values[q.id]]));
            send("saveInterview", { id, answers });
          },
          "primary",
          "check",
        ),
      );
    area.append(close);
    if (!data.sample) area.append(terminal);
  } else {
    const progress = el("div", "meter");
    for (const [i] of visible.entries())
      progress.append(el("i", i === index ? "current" : i < index ? "done" : ""));
    area.append(
      row(el("small", "", "Question " + (index + 1) + " of " + visible.length), close),
      progress,
      title,
    );
    if (field.help) area.append(el("p", "", field.help));
    const form = el("form", "response");
    form.noValidate = true;
    const error = el("p", "issue");
    error.setAttribute("role", "alert");
    error.id = "answer-error";
    const key = field.id;
    const current = values[key];
    const options =
      field.kind === "confirm"
        ? [
            { value: true, label: "Yes" },
            { value: false, label: "No" },
          ]
        : field.options;
    let first;
    function update(value) {
      values[key] = value;
      edited.add(key);
      if (key === "domain" && !value) {
        delete values.dnsProvider;
        edited.delete("dnsProvider");
      }
      error.textContent = "";
      first?.removeAttribute("aria-invalid");
      form.querySelector(".origin").textContent = "Your answer";
    }
    form.append(el("small", "origin", source(field)));
    if (options) {
      const group = el("div", "choices");
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", field.prompt);
      for (const option of options) {
        const label = el("label", "choice");
        const radio = el("input");
        first ??= radio;
        radio.type = "radio";
        radio.name = "answer";
        radio.checked = current === option.value;
        radio.disabled = data.busy;
        radio.onchange = () => update(option.value);
        const copy = el("span");
        copy.append(el("strong", "", option.label));
        if (option.hint) copy.append(el("small", "", option.hint));
        label.append(radio, copy);
        group.append(label);
      }
      form.append(group);
    } else {
      const money = field.kind === "money";
      const input = el("input", "entry");
      input.type = money ? "number" : "text";
      input.autocomplete = "off";
      const line = field.format === "line";
      input.placeholder = money ? "15" : line ? (typeof field.default === "string" ? field.default : "") : "app.example.com";
      input.setAttribute("aria-label", money ? "Monthly amount" : line ? field.prompt : "Domain");
      input.spellcheck = false;
      input.disabled = data.busy;
      input.value = money
        ? Number.isFinite(current?.amount)
          ? current.amount
          : ""
        : (current ?? "");
      first = input;
      if (money) {
        input.step = "any";
        let currency = current?.currency || "EUR";
        const picker = select(
          "Currency",
          ["EUR", "USD"].map((value) => ({ value, text: value })),
          currency,
          (v) => {
            currency = v;
            update({ amount: input.valueAsNumber, currency });
          },
        );
        input.oninput = () => update({ amount: input.valueAsNumber, currency });
        form.append(row(input, picker));
      } else {
        input.oninput = () => update(input.value.trim());
        form.append(input);
      }
    }
    first.setAttribute("aria-describedby", error.id);
    function advance() {
      try {
        values[key] = checkAnswer(field, values[key]);
      } catch (err) {
        error.textContent = err.message;
        first.setAttribute("aria-invalid", "true");
        first.focus();
        return;
      }
      const next = applicable(questions, values);
      if (wizard.editing) {
        if (key === "domain" && values.domain) {
          const dns = next.findIndex((q) => q.id === "dnsProvider");
          if (dns >= 0) return go(dns, true);
        }
        const missing = next.findIndex((q) => {
          try {
            checkAnswer(q, values[q.id]);
            return false;
          } catch {
            return true;
          }
        });
        return go(missing < 0 ? next.length : missing, missing >= 0);
      }
      go(index + 1);
    }
    const next = button(
      wizard.editing || index === visible.length - 1 ? "Review answers" : "Next",
      advance,
      "primary",
      "arrow",
    );
    const actions = row();
    if (index > 0 && !wizard.editing)
      actions.append(button("Back", () => go(index - 1), "quiet", "left"));
    actions.append(next);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!data.busy) advance();
    };
    form.append(error, actions);
    if (
      !field.required &&
      field.default !== undefined &&
      field.id !== "dnsProvider" &&
      field.id !== "domain"
    )
      form.append(
        button(
          "Use default",
          () => {
            values[key] = field.default;
            edited.delete(key);
            advance();
          },
          "text",
        ),
      );
    if (field.format === "line" && !field.required && field.default === undefined)
      form.append(
        button(
          "Leave empty",
          () => {
            update("");
            advance();
          },
          "text",
        ),
      );
    if (field.id === "domain")
      form.append(
        button(
          "Decide later",
          () => {
            update("");
            advance();
          },
          "text",
        ),
      );
    area.append(form);
    if (key === "provider" && !data.sample)
      area.append(
        el(
          "p",
          "caption",
          "A server you have, your Portainer, your Kubernetes cluster and a hosting account each get their own questions next. netcup and Proxmox VE start in the terminal interview, which asks for their server's details. A hosting account is offered once its panel or SFTP details are saved under credentials.",
        ),
        terminal,
      );
  }
  mount.append(area);
  if (!data.busy) {
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
