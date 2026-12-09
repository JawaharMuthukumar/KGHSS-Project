import { activeLanguage, translate } from "./index";

/**
 * Bell / toast items come from the server in English (/portal/alerts). For a student in Tamil, rebuild the fixed
 * parts in Tamil; anything a teacher typed (homework text, a rejection note) and dates stay as they are.
 */
export function translateAlert(item) {
  if (activeLanguage() !== "ta") return item;
  const t = (text, vars) => translate(text, vars);
  const key = item.key || "";
  let { title, detail } = item;
  const cert = (re, template) => {
    const m = (detail || "").match(re);
    if (m) detail = t(template, { type: t(m[1]) });
  };

  if (key.startsWith("certificate-hm-")) {
    cert(/^(\w+) certificate moved to the Head Master$/, "{type} certificate moved to the Head Master");
  } else if (key.startsWith("certificate-ready-")) {
    cert(/^(\w+) certificate printed — collect it from the Head Master$/, "{type} certificate printed — collect it from the Head Master");
  } else if (key.startsWith("certificate-rejected-")) {
    cert(/^(\w+) certificate$/, "{type} certificate");
  } else if (key.startsWith("homework-")) {
    const m = (title || "").match(/^New homework · (.+)$/);
    if (m) title = t("New homework · {subject}", { subject: t(m[1]) });
  }
  return { ...item, title: t(title), detail };
}
