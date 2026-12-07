import { useEffect, useState } from "react";
import PageHero from "../ui/PageHero";
import Container from "../ui/Container";
import SectionHeading from "../ui/SectionHeading";
import Reveal from "../ui/Reveal";
import Icon from "../ui/Icon";
import SEO from "../utility/SEO";
import { api, resolveMediaUrl } from "../../lib/apiClient";
import { formatDate } from "../../utils/formatDate";

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function Photo({ member, size }) {
  const [broken, setBroken] = useState(false);
  if (member.photo_url && !broken) {
    return (
      <img
        src={resolveMediaUrl(member.photo_url)}
        alt={member.name}
        loading="lazy"
        onError={() => setBroken(true)}
        className={`${size} rounded-full object-cover border-4 border-white shadow-soft shrink-0`}
      />
    );
  }
  return (
    <span className={`${size} rounded-full bg-navy text-gold-light font-heading font-bold flex items-center justify-center border-4 border-white shadow-soft shrink-0`}>
      {initials(member.name)}
    </span>
  );
}

const since = (m) => (m.since ? `Since ${formatDate(m.since)}` : null);

/**
 * The same page for every school committee — Alumni Association, PTA and SMC: what it does, when it meets, and its
 * office bearers (the first one, its head, shown larger). Everything comes from the HM's Committees page.
 */
export default function CommitteePage({ committeeKey, seoTitle, seoDescription, heroTitle, heroDescription, trailLabel, children }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get(`/public/committees/${committeeKey}`)
      .then(setData)
      .catch(() => setFailed(true));
  }, [committeeKey]);

  const members = data?.members || [];
  const [head, ...others] = members;

  return (
    <>
      <SEO title={seoTitle} description={seoDescription} />
      <PageHero eyebrow="Community" title={heroTitle} description={heroDescription} trail={[{ label: "Community", to: "/alumni" }, { label: trailLabel }]} />

      <section className="py-20 sm:py-28">
        <Container className="grid lg:grid-cols-2 gap-12 lg:gap-16">
          <Reveal>
            <SectionHeading eyebrow="About" title={data?.name || heroTitle} className="mb-0" />
            <p className="mt-6 text-ink/70 leading-relaxed whitespace-pre-line">{data?.about || (failed ? "" : "…")}</p>
          </Reveal>
          <Reveal delay={0.08}>
            <div className="bg-navy rounded-3xl p-8 sm:p-10 text-white h-full">
              <span className="flex items-center justify-center w-12 h-12 rounded-xl bg-gold/15 text-gold-light mb-6">
                <Icon name="CalendarDays" size={22} />
              </span>
              <h3 className="text-lg font-heading font-bold mb-3">Meetings</h3>
              <p className="text-white/75 leading-relaxed whitespace-pre-line">{data?.meetings || (failed ? "" : "…")}</p>
            </div>
          </Reveal>
        </Container>
      </section>

      <section className="py-20 sm:py-28 bg-sky/60">
        <Container>
          <SectionHeading align="center" eyebrow="Committee" title="Office Bearers" description={`The ${data?.name || heroTitle} for this year.`} />

          {data && members.length === 0 && (
            <div className="mt-10 bg-white rounded-2xl border border-navy/8 shadow-soft p-8 text-center text-ink/55">Committee details will be updated soon.</div>
          )}

          {head && (
            <Reveal>
              <div className="mt-10 max-w-3xl mx-auto bg-white rounded-3xl border border-gold/30 shadow-soft p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
                <Photo member={head} size="w-32 h-32 text-3xl" />
                <div className="min-w-0">
                  <span className="inline-block text-xs font-bold uppercase tracking-[0.18em] text-gold-dark bg-gold/12 rounded-full px-3 py-1 mb-2">{head.role}</span>
                  <p className="font-heading font-bold text-navy text-2xl">{head.name}</p>
                  {head.details && <p className="text-ink/65 mt-1">{head.details}</p>}
                  {since(head) && (
                    <p className="text-sm text-ink/45 mt-2 inline-flex items-center gap-1.5">
                      <Icon name="CalendarDays" size={14} /> {since(head)}
                    </p>
                  )}
                </div>
              </div>
            </Reveal>
          )}

          {others.length > 0 && (
            // Centred rows (up to 4 a row), so one or two members under the head don't sit off to the left
            <div className="mt-5 flex flex-wrap justify-center gap-5">
              {others.map((m, i) => (
                <Reveal key={m.id} delay={(i % 4) * 0.06} className="w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(25%-0.9375rem)]">
                  <div className="h-full bg-white rounded-2xl border border-navy/8 shadow-soft p-6 text-center flex flex-col items-center">
                    <Photo member={m} size="w-24 h-24 text-xl" />
                    <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-teal">{m.role}</p>
                    <p className="font-heading font-semibold text-navy mt-1">{m.name}</p>
                    {m.details && <p className="text-sm text-ink/55 mt-1">{m.details}</p>}
                    {since(m) && <p className="text-xs text-ink/40 mt-2">{since(m)}</p>}
                  </div>
                </Reveal>
              ))}
            </div>
          )}
        </Container>
      </section>

      {children}
    </>
  );
}
