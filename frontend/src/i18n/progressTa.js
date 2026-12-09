import { translate } from "./index";

/**
 * Tamil versions of the My Progress messages. The server writes them in English (backend analytics.py
 * _subject_tip / student_progress / _topper_gap); every number they use is in the same response, so the Tamil text
 * is built here with the same rules. Keep both in step when the rules change.
 */
const ta = (text) => translate(text, undefined, "ta");
const num = (v) => String(Number(v)); // like Python's f"{v:g}" for these values
const subj = (s) => ta(s);

export function subjectTipTa({ subject, latest: pct, change }) {
  const s = subj(subject);
  let tip;
  if (pct < 35) tip = `தேர்ச்சி மதிப்பெண்ணுக்குக் கீழே உள்ளது. ${s} அடிப்படைப் பாடங்களை தினமும் படியுங்கள், பழைய வினாத்தாள்களைப் பயிற்சி செய்யுங்கள், புரியாத பாடங்களை ${s} ஆசிரியரிடம் மீண்டும் கேளுங்கள்.`;
  else if (pct < 50) tip = `தேர்ச்சி பெற்றுள்ளீர்கள், ஆனால் குறைந்த மதிப்பெண். ${s} பாடத்துக்குத் தினமும் 30 நிமிடம் ஒதுக்குங்கள்: பாடங்களை மீண்டும் படியுங்கள், முக்கிய விடைகளைக் கற்றுக்கொள்ளுங்கள், வாரம் ஒரு பயிற்சித் தேர்வு எழுதுங்கள்.`;
  else if (pct < 75) tip = "நல்ல அடித்தளம். மதிப்பெண் குறைந்த கேள்விகளைப் பார்த்து அவற்றைப் பயிற்சி செய்யுங்கள்; சிறு வினாக்களில் முழு மதிப்பெண் பெற முயலுங்கள்.";
  else if (pct < 90) tip = "மிக நன்று. தொடர்ந்து படியுங்கள்; 90+ பெற தெளிவாக, படிப்படியாக விடை எழுதுங்கள்.";
  else tip = "அருமை! இதே முறையைத் தொடருங்கள். ஒரு பாடத்தை நண்பருக்கு விளக்கிச் சொன்னால் இன்னும் நன்றாக நினைவில் நிற்கும்.";
  if (change != null && change >= 5) tip = `கடந்த தேர்வை விட ${num(change)}% கூடியுள்ளது — உங்கள் முயற்சி பலன் தருகிறது. ${tip}`;
  else if (change != null && change <= -5) tip = `கடந்த தேர்வை விட ${num(Math.abs(change))}% குறைந்துள்ளது. எந்தப் பாடங்களில் குறைந்தது என்று பார்த்து அவற்றை முதலில் படியுங்கள். ${tip}`;
  return tip;
}

export function overallMessageTa(o) {
  const last = ta(o.latest_term);
  const before = o.previous_term ? ta(o.previous_term) : null;
  let msg;
  if (o.change == null) msg = `${last} தேர்வில் ${o.latest}% பெற்றுள்ளீர்கள். அடுத்த தேர்வுக்குப் பிறகு, எவ்வளவு முன்னேறினீர்கள் என்று இந்தப் பக்கம் காட்டும்.`;
  else if (o.change >= 3) msg = `வாழ்த்துகள்! ${before} தேர்வை விட ${last} தேர்வில் ${num(o.change)}% கூடுதலாகப் பெற்றுள்ளீர்கள். இதே முயற்சியைத் தொடருங்கள்.`;
  else if (o.change <= -3) msg = `${before} தேர்வை விட ${last} தேர்வில் உங்கள் மதிப்பெண் ${num(Math.abs(o.change))}% குறைந்துள்ளது. தினமும் கொஞ்சம் படித்தால் மீண்டும் உயர்த்தலாம்.`;
  else msg = `உங்கள் மதிப்பெண் கிட்டத்தட்ட அதே அளவில் உள்ளது (${o.previous}% → ${o.latest}%). குறைவான பாடத்தில் கவனம் செலுத்தினால் மொத்த மதிப்பெண் உயரும்.`;
  if (o.weakest && o.weakest.percent < 35) msg += ` இப்போது முக்கியம்: ${subj(o.weakest.subject)} (${o.weakest.percent}%). முதலில் தேர்ச்சி மதிப்பெண்ணைப் பெறுங்கள்.`;
  return msg;
}

export function topperMessageTa(t) {
  const term = ta(t.term);
  const focus = t.focus.map((name) => t.subjects.find((s) => s.subject === name)).filter(Boolean);
  let msg;
  if (t.gap <= 0) {
    msg = `${term} தேர்வில் வகுப்பின் முதல் மதிப்பெண் உங்களுடையதுதான்! முதலிடத்தில் இருக்க எல்லாப் பாடங்களையும் தொடர்ந்து படியுங்கள்.`;
    if (focus.length) msg += ` முதலிடத்தைத் தக்கவைக்க, ${focus.map((s) => `${subj(s.subject)} (அந்தப் பாடத்தின் அதிக மதிப்பெண்ணை விட ${num(s.gap)} குறைவு)`).join(" மற்றும் ")} பாடங்களில் இன்னும் முன்னேறுங்கள்.`;
  } else {
    msg = `${term} தேர்வில் வகுப்பின் முதல் மதிப்பெண் ${num(t.top_total)}/${num(t.max_total)}; உங்கள் மதிப்பெண் ${num(t.my_total)}. அதை அடைய இன்னும் ${num(t.gap)} மதிப்பெண் தேவை.`;
    if (focus.length) {
      msg += ` அதிக இடைவெளி உள்ள பாடங்கள்: ${focus.map((s) => `${subj(s.subject)} (அதிக மதிப்பெண்ணை விட ${num(s.gap)} குறைவு)`).join(" மற்றும் ")} — இந்த வாரம் இவற்றுக்கு அதிக நேரம் கொடுங்கள்.`;
      const half = focus.reduce((n, s) => n + s.gap, 0) / 2;
      if (half >= 1) msg += ` இந்த இடைவெளியில் பாதியைக் குறைத்தாலே மொத்தத்தில் சுமார் ${num(Math.round(half))} மதிப்பெண் கூடும்.`;
    }
  }
  const tops = t.subjects.filter((s) => s.is_top).map((s) => subj(s.subject));
  if (tops.length && t.gap > 0) msg += ` ${tops.join(", ")} பாடங்களில் ஏற்கனவே வகுப்பின் அதிக மதிப்பெண் உங்களுடையது. வாழ்த்துகள்!`;
  return msg;
}
