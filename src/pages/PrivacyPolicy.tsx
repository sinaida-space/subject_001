import { lazy, Suspense } from 'react';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useRenderMode } from '@/hooks/useRenderMode';
import ObfuscatedMailto from '@/components/ObfuscatedMailto';
import Header from '@/components/Header';
import ContactChannel from '@/components/ContactChannel';
import Footer from '@/components/Footer';
import { BackLink, H1_CLASS, KICKER_CLASS, LEAD_CLASS, PAGE_MAIN_CLASS, RuledRows } from '@/components/PageParts';

const jump = (href: string, text: string) => (
  <a href={href} className="transition-colors hover:text-primary-legible">
    {text}
  </a>
);

const ParticleField = lazy(() => import('@/components/ParticleField'));

const PrivacyPolicy = () => {
  usePageMeta({
    title: 'Privacy Policy | Sinaida Krivchenko',
    description: 'How this website handles personal data, what it stores, and the rights visitors have under GDPR.',
    canonical: 'https://sinaida.eu/privacy/',
  });

  const { mode } = useRenderMode();

  return (
    <div className="relative min-h-screen bg-background">
      {/* Same starfield as the case study template — dialed down, a subtle
          sense of continuity behind a page that's mostly here to be read. */}
      {mode === 'full' && (
        <Suspense fallback={null}>
          <ParticleField />
        </Suspense>
      )}
      <Header />
      <main id="main-content" tabIndex={-1} className={PAGE_MAIN_CLASS}>
        <BackLink />
        <div className={KICKER_CLASS}>Privacy</div>
        <h1 className={H1_CLASS}>Privacy policy</h1>
        <div className="relative isolate">
          <p className={LEAD_CLASS}>This site keeps as little about you as it&nbsp;can. Here is exactly what, and&nbsp;why.</p>
        </div>

        {/* the topic index, as About's ruled table; each row jumps to its section */}
        <RuledRows
          className="mt-14"
          rows={[
            { label: 'Data', value: jump('#data', 'What I collect, how, and how I use it') },
            { label: 'Storage', value: jump('#storage', 'Where it lives and who provides the service') },
            { label: 'Analytics', value: jump('#analytics', 'Aggregate visit statistics, no tracking cookies') },
            { label: 'Video', value: jump('#video', 'Embedded video, and what it sends') },
            { label: 'Cookies', value: jump('#cookies', 'Which ones, and how to manage them') },
            { label: 'Rights', value: jump('#rights', 'What you can ask for, and how') },
            { label: 'Contact', value: jump('#contact-me', 'How to reach me or the authority') },
          ]}
        />

        <div className="mt-8 space-y-6 font-mono text-[19px] leading-[1.5] text-foreground/85 md:ml-[calc(100%*5/12)] [&>p]:max-w-[62ch] [&>ul]:max-w-[62ch]">
          <p>In this policy, &ldquo;I&rdquo; and &ldquo;me&rdquo; mean Sinaida Krivchenko, who runs this&nbsp;website.</p>

          <h2 id="data" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">What data do I collect?</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Personal identification information (Name, email address, etc.) should you choose to reach out via the email link on this website or external links.</li>
            <li>Basic technical data processed on my behalf by the infrastructure providers that deliver this website, Cloudflare (the reverse proxy and CDN in front of the site), GitHub Pages (hosting), and Fastly (the content delivery network GitHub Pages serves through): IP address, browser type, device/request metadata, and approximate location derived from IP address.</li>
          </ul>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How do I collect your data?</h2>
          <p>You directly provide most of the data I collect. I collect and process data when you:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Voluntarily reach out via the email link on this website.</li>
            <li>Use or view my website, where basic technical signals are automatically processed by Cloudflare, GitHub Pages, and Fastly as part of serving the page to you.</li>
          </ul>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How will I use your data?</h2>
          <p>I collect your data so that I can:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Respond to your inquiries regarding collaborations, AI visuals, or interactive systems.</li>
            <li>Improve website functionality and user experience.</li>
          </ul>

          <h2 id="storage" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How do I store your data?</h2>
          <p>The website itself stores no personal data: it has no forms, accounts or database. If you write to me, your message stays in my email for as long as the conversation needs it, or until you ask me to delete it. Technical request logs held by Cloudflare, GitHub Pages, and Fastly are retained only for the short period those providers need for security and reliability purposes, per their own retention schedules. I do not extend or separately store these logs myself.</p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Third-party service providers</h2>
          <p>
            This website is delivered to you through three infrastructure providers acting as processors on my behalf. Cloudflare sits in front of the website, GitHub Pages hosts it, and Fastly is the content delivery network GitHub Pages serves through. Cloudflare also produces the aggregate analytics described in the next section:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li><span className="text-foreground">Cloudflare, Inc.</span>: sits in front of this website as a reverse proxy and CDN. It provides content delivery, TLS/HTTPS termination, and protection against denial-of-service attacks and automated abuse. It processes your IP address, browser and device metadata (user agent), the URL requested, timestamps, and your approximate country derived from IP address. It also produces the aggregate analytics described in the Analytics section below, and it runs Network Error Logging, which reports failed connection attempts back to Cloudflare so delivery problems can be detected. Cloudflare, Inc. is based in the United States. Where it processes data outside the EU/EEA, that transfer relies on the safeguards set out in Cloudflare's own Data Processing Addendum, which incorporates the EU Standard Contractual Clauses. Legal basis: legitimate interest in delivering the website securely and reliably, and in understanding in aggregate how it is used.</li>
            <li><span className="text-foreground">GitHub, Inc. (a Microsoft company)</span>: operates GitHub Pages, which hosts and serves this website's files, sitting behind Cloudflare in the delivery chain. As an inherent part of delivering the page, it processes your IP address, browser and device metadata, and request logs. GitHub is based in the United States. Where GitHub processes data outside the EU/EEA, that transfer relies on the safeguards set out in GitHub's own Data Protection Agreement, which incorporates the EU Standard Contractual Clauses. Legal basis: legitimate interest, necessary to deliver the website.</li>
            <li><span className="text-foreground">Fastly, Inc.</span>: is the content delivery network GitHub Pages serves this website through, behind Cloudflare. It processes the same categories of technical data, IP address, browser and device metadata, and request logs, for the purpose of delivery and caching. Fastly is based in the United States and acts as GitHub's subprocessor; it is not my direct contractual counterparty. Where Fastly processes data outside the EU/EEA, that transfer relies on the safeguards set out in Fastly's own Data Processing Addendum, which incorporates the EU Standard Contractual Clauses. Legal basis: legitimate interest, necessary to deliver the website.</li>
          </ul>
          <p>
            None of these three providers is used to build an advertising profile of you. Their data is not sold or shared onward, and I don't receive or store their raw request logs myself.
          </p>
          <p className="text-muted-foreground">
            The &ldquo;book a call&rdquo; link opens Calendly (Calendly, LLC, United States), a separate service with its own privacy policy. Nothing from Calendly loads on this website until you follow that link.
          </p>

          <h2 id="analytics" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Analytics</h2>
          <p>
            Cloudflare's analytics is enabled for this website. Because every request already passes through Cloudflare on its way to me, Cloudflare counts those requests as it serves them and reports aggregate figures back to me: how many visits the site received, which pages were viewed, which countries visitors came from, which browsers and device types they used, which sites referred them here, and how quickly pages were delivered.
          </p>
          <p>
            This measurement happens entirely on Cloudflare's servers, from the request data described above. No script for it runs in your browser, it sets no cookies, and it stores nothing on your device. It does not follow you across other websites, does not build a profile of you, and does not attempt to identify you individually.
          </p>
          <p>
            Legal basis: legitimate interest in understanding in aggregate how the site is used, so I can improve it. This analytics is cookieless and does not identify individuals, so it falls outside the ePrivacy rules that require consent for storing or accessing information on your device, and I can rely on legitimate interest here.
          </p>
          <p>
            I weighed that interest against your privacy before turning this on. The measure counts visits in aggregate, keeps nothing on your device, and produces figures that cannot be traced back to a person, so the effect on you is minimal while it still tells me whether the work reaches anyone. If you disagree with that judgement in your own case, exercise your right to object and I will stop processing your data for this purpose.
          </p>
          <p>
            If you object to this processing, you can tell me using the contact details further down; see the right to object entry under "What are your data protection rights?" below.
          </p>

          <h2 id="video" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Embedded video</h2>
          <p>
            Some project pages include videos hosted on YouTube. Until you press play, nothing is requested from YouTube or Google: the still image you see is served from this website. When you press play, the YouTube player loads directly from Google, which at that point receives your IP address and can set its own cookies. That happens only on your action, and Google's privacy policy governs what it does with the data. If you would rather not load it, don't press play; the written case study stands on its own.
          </p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Marketing</h2>
          <p>I don’t send marketing communications and I don’t operate a mailing list. If you email me, I reply to you about your enquiry and nothing else.</p>

          <h2 id="rights" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">What are your data protection rights?</h2>
          <p>Under GDPR (General Data Protection Regulation), you are entitled to the following:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>The right to access – You have the right to request copies of your personal data.</li>
            <li>The right to rectification – You have the right to request that I correct any information you believe is inaccurate.</li>
            <li>The right to erasure – You have the right to request that I erase your personal data, under certain conditions.</li>
            <li>The right to restrict processing – You have the right to request that I restrict the processing of your personal data.</li>
            <li>The right to data portability – You have the right to receive your personal data in a structured, commonly used, machine-readable format, and to have it transmitted to another controller.</li>
            <li>The right to object – You have the right to object to processing of your personal data that is carried out on the basis of legitimate interest.</li>
            <li>The right to withdraw consent – Where I process your data based on your consent, you can withdraw that consent at any time, and withdrawing is as easy as giving it. Withdrawing consent does not affect the lawfulness of processing carried out before the withdrawal.</li>
            <li>The right to lodge a complaint – You have the right to lodge a complaint with a supervisory authority. See "How to contact the appropriate authority" below.</li>
          </ul>
          <p>I answer requests within one month of receipt. The first copy of your personal data is provided free of charge.</p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Automated decision-making and profiling</h2>
          <p>This website does not carry out automated decision-making or profiling that produces legal effects concerning you or similarly significantly affects you.</p>

          <h2 id="cookies" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Cookies</h2>
          <p>This website sets no cookies at all. I use browser local storage for exactly two preferences: whether you have acknowledged the storage notice, and whether you have chosen the lite or full render mode of the site. Both are strictly necessary for the website to function, and neither is transmitted anywhere. During a visit, the site also keeps a few technical flags in session storage, such as the animation quality measured for your device. Your browser deletes them when you close the tab, and they are never transmitted either. Cloudflare's security layer may, in rare cases, set a short-lived cookie when it needs to verify that a request is not automated. This happens only when Cloudflare detects unusual traffic on the site, it is strictly necessary for security, and it is exempt from the requirement for consent. It is not used for tracking.</p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How do I use cookies?</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Remembering whether you have accepted, declined, or limited the cookie notice.</li>
            <li>Keeping interactive website elements functional during your session.</li>
          </ul>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">What types of cookies do I use?</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Functionality – I use local browser storage to remember your selected preferences.</li>
            <li>Security – Cloudflare may occasionally set a short-lived cookie to verify that a request is not automated, described under Cookies above.</li>
            <li>Analytics – Cloudflare's analytics is cookieless and sets no cookie, described under Analytics above.</li>
          </ul>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How to manage cookies</h2>
          <p>Because this website sets no cookies, blocking cookies in your browser changes nothing. If you block local storage instead, the storage notice will reappear on each visit and your chosen render mode will not be remembered.</p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Privacy policies of other websites</h2>
          <p>The Website contains links to other websites (such as Instagram or LinkedIn). My privacy policy applies only to my website, so if you click on a link to another website, you should read their privacy policy.</p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">Changes to my privacy policy</h2>
          <p>I keep my privacy policy under regular review and place any updates on this web page. This privacy policy was last updated on July 24, 2026.</p>

          <h2 id="contact-me" className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How to contact me</h2>
          <p>
            If you have any questions about this privacy policy, the data I hold on you, or you would like to exercise one of your data protection rights, please do not hesitate to contact me.
          </p>
          <p>
            Name: Sinaida Krivchenko<br />
            Location: Prague, Czechia<br />
            Email:{' '}
            <ObfuscatedMailto
              label={'gallant_mod5v [at] icloud [dot] com'}
              className="text-primary-legible underline underline-offset-2 hover:text-accent transition-colors"
            />
          </p>

          <h2 className="clinical-label !mt-16 scroll-mt-24 text-primary-legible">How to contact the appropriate authority</h2>
          <p>
            Should you wish to report a complaint or if you feel that I have not addressed your concern in a satisfactory manner, you may contact the Office for Personal Data Protection (Úřad pro ochranu osobních údajů) in the Czech Republic.
          </p>
          <p>
            Address: Pplk. Sochora 27, 170 00 Prague 7, Czech Republic<br />
            Email: posta@uoou.cz
          </p>
        </div>
      </main>
      <ContactChannel question="A question about your data?" />
      <Footer />
    </div>
  );
};

export default PrivacyPolicy;
