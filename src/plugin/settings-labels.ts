// Obsidian also treats aria-label as a tooltip. Keep accessible names in the
// settings pane without changing the shared controls used by the canvas.
export function watchSettingNames(root: HTMLElement, navigation: HTMLElement) {
  const names = navigation.createDiv();
  names.hidden = true;
  const ids = new Map<string,string>();
  const selector = "[aria-label], [title]";
  const label = (element: Element) => {
    const text = element.getAttribute("aria-label") || element.getAttribute("title");
    element.removeAttribute("aria-label");
    element.removeAttribute("title");
    // Inert previews reuse the canvas renderer, including its editing hints.
    if (!text || element.closest("[inert]")) return;
    if (element.matches("button") && element.textContent?.trim() === text) {
      element.removeAttribute("aria-labelledby");
      return;
    }
    let id = ids.get(text);
    if (!id) {
      id = "fc-label-" + crypto.randomUUID();
      const name = names.createSpan({ text, attr: { id } });
      name.hidden = true;
      ids.set(text,id);
    }
    element.setAttribute("aria-labelledby",id);
  };
  const scan = (parent: Element) => {
    if (parent.matches(selector)) label(parent);
    parent.querySelectorAll(selector).forEach(label);
  };
  // Tabs, palettes and key recorders can replace controls or change their names.
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "attributes") {
        const target = record.target as Element;
        if (target.matches(selector) && root.contains(target)) label(target);
      } else {
        for (const child of record.addedNodes)
          if (child.nodeType === 1 && !names.contains(child) && root.contains(child)) scan(child as Element);
      }
    }
  });
  scan(root);
  observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-label","title"]});
  return observer;
}
