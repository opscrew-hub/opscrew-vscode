"use strict";
function renderDesign(panel) {
  const area = el("section", "comparison");
  const header = el("h1", "", "Compare options");
  header.tabIndex = -1;
  area.append(
    row(
      el("strong", "", data.project + " / " + (data.app === "." ? "Main app" : data.app)),
      el("span", "tag", data.env),
    ),
    row(header, button("Close comparison", "closeDesign", "icon", "close")),
  );
  area.append(
    el("p", "scope-line", panel.provider + " · Budget " + panel.budget + " / month"),
    el("small", "", panel.destination),
  );
  for (const warning of panel.warnings) area.append(el("p", "caption", warning));
  const grid = el("div", "option-grid");
  for (const o of panel.options) {
    const card = el("article", "option-card");
    const title = el("h2", "", o.title);
    if (o.recommended) card.append(el("small", "pick", "Recommended"));
    card.append(
      title,
      row(
        el("strong", "price", o.monthly),
        el("small", o.fit === "Over budget" ? "alert" : "", o.fit),
      ),
      el("small", "", "Per month · " + o.tax),
      el("small", "", o.pricing),
    );
    const box = el("div", "specs");
    box.append(
      el("strong", "", [o.machine, o.location].filter(Boolean).join(" · ")),
      el("div", "", o.resources),
      el("div", "", o.backups),
    );
    card.append(box);
    const details = el("details");
    details.append(el("summary", "", "Cost and trade-offs"));
    for (const line of o.lines)
      details.append(row(el("span", "", line.item), el("strong", "", line.monthly)));
    if (!o.lines.length) details.append(el("p", "caption", "No itemized prices supplied."));
    if (o.external.length)
      details.append(el("p", "caption", "External services · " + o.external.join(", ")));
    details.append(
      el("p", "caption", "Only listed costs are shown. Check third-party fees separately."),
    );
    if (o.summary) details.append(el("p", "", o.summary));
    if (o.tradeoffs.length) {
      const points = el("ul");
      for (const line of o.tradeoffs) points.append(el("li", "", line));
      details.append(points);
    }
    card.append(details);
    if (!panel.blocked) {
      const choice = button(
        data.sample ? "Choose sample" : "Review and save",
        () => send("chooseDesign", { id: panel.id, optionId: o.id }),
        "secondary",
        "arrow",
      );
      choice.setAttribute("aria-label", choice.title + " · " + o.title);
      choice.disabled ||= !o.selectable;
      card.append(choice);
    }
    grid.append(card);
  }
  area.append(grid, button("Back to workflow", "closeDesign", "text", "left"));
  if (!data.sample)
    area.append(
      button("Design in terminal", () => send("run", { value: "design" }), "text", "play"),
    );
  mount.append(area);
  if (!data.busy) {
    header.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
