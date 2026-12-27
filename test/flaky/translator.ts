const HTML = "http://www.w3.org/1999/xhtml";

function translate(text: Text): void {
  if (text.parentElement?.localName === "font") return;
  const outer = document.createElementNS(HTML, "font");
  const inner = document.createElementNS(HTML, "font");
  outer.append(inner);
  text.replaceWith(outer);
  inner.append(text.data);
}

function translateAll(root: Node): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) texts.push(node);
  }
  for (const text of texts) translate(text);
}

export function translatePage(): () => void {
  translateAll(document.body);
  const observer = new MutationObserver(() => {
    translateAll(document.body);
  });
  observer.observe(document.body, { characterData: true, childList: true, subtree: true });
  return () => {
    observer.disconnect();
  };
}
