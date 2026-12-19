"use client";

// The customer picks a language for the page (Google's free website translator, like DripJobs' portal). Nothing loads
// from Google until a language other than English is picked; the choice is kept in Google's own `googtrans` cookie.

import { useEffect, useMemo, useState } from "react";
import { IconGlobe } from "./icons";

// Languages Google's website translator offers (codes as Google uses them).
const CODES =
  "af sq am ar hy as ay az bm eu be bn bho bs bg ca ceb ny zh-CN zh-TW co hr cs da dv doi nl eo et ee tl fi fr fy gl ka de el gn gu ht ha haw iw hi hmn hu is ig ilo id ga it ja jw kn kk km rw gom ko kri ku ckb ky lo la lv ln lt lg lb mk mai mg ms ml mt mi mr mni-Mtei lus mn my ne no or om ps fa pl pt pa qu ro ru sm sa gd nso sr st sn sd si sk sl so es su sw sv tg ta tt te th ti ts tr tk ak uk ur ug uz vi cy xh yi yo zu".split(
    " ",
  );

const COOKIE = "googtrans";

function readChoice() {
  const m = document.cookie.match(/(?:^|; )googtrans=\/en\/([^;]+)/);
  return m ? decodeURIComponent(m[1]!) : "en";
}

function writeChoice(code: string) {
  const host = location.hostname;
  const domains = ["", host, `.${host.split(".").slice(-2).join(".")}`];
  for (const d of domains) {
    const dom = d ? `; domain=${d}` : "";
    document.cookie = code === "en" ? `${COOKIE}=; path=/${dom}; expires=Thu, 01 Jan 1970 00:00:00 GMT` : `${COOKIE}=/en/${code}; path=/${dom}`;
  }
}

function loadTranslator() {
  if (document.getElementById("gt-script")) return;
  const w = window as unknown as { googleTranslateElementInit?: () => void; google?: { translate: { TranslateElement: new (o: object, id: string) => unknown } } };
  w.googleTranslateElementInit = () => {
    if (w.google) new w.google.translate.TranslateElement({ pageLanguage: "en", autoDisplay: false }, "gt-element");
  };
  const s = document.createElement("script");
  s.id = "gt-script";
  s.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
  s.async = true;
  document.body.appendChild(s);
}

export function LanguagePicker({ compact }: { compact?: boolean }) {
  const [code, setCode] = useState("en");
  const names = useMemo(() => {
    let dn: Intl.DisplayNames | null = null;
    try {
      dn = new Intl.DisplayNames(["en"], { type: "language" });
    } catch {}
    const name = (c: string) => {
      try {
        return dn?.of(c === "iw" ? "he" : c === "jw" ? "jv" : c === "mni-Mtei" ? "mni" : c) ?? c;
      } catch {
        return c;
      }
    };
    return CODES.map((c) => ({ code: c, name: name(c) })).sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  useEffect(() => {
    const c = readChoice();
    if (c !== "en") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the cookie is only readable in the browser
      setCode(c);
      loadTranslator();
    }
  }, []);

  const choose = (c: string) => {
    setCode(c);
    writeChoice(c);
    location.reload();
  };

  return (
    <div className={`notranslate flex items-center gap-2 ${compact ? "w-full" : ""}`} translate="no">
      <IconGlobe className="size-4 shrink-0 text-gray-500" />
      <div className={compact ? "flex-1" : ""}>
        <select aria-label="Language" value={code} onChange={(e) => choose(e.target.value)} className={`rounded-md border border-gray-300 bg-white py-1.5 pr-8 pl-2.5 text-sm text-gray-800 ${compact ? "w-full" : "w-48"}`}>
          <option value="en">English (original)</option>
          {names.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <p className="mt-0.5 text-right text-[10px] leading-none text-gray-400">Powered by Google Translate</p>
      </div>
      <div id="gt-element" className="hidden" />
    </div>
  );
}
