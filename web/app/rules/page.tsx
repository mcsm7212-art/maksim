import { BLOCK_PROS } from '@/components/BlockPerson';
import { getT, titled } from '@/lib/i18n';
export const generateMetadata = titled('Rules');
export default async function Rules() {
  const tr = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr("How NovaFides works")}</div><h1 className="pt">{tr("Rules for clients and pros")}</h1>
      <h2 className="h3">{tr("You choose who gets your request")}</h2><p className="mu">{tr("You see every pro, compare them and can ask up to three at once: each pro sees how many you asked. Nobody else receives it, and the job goes to the one pro you choose. We never sell leads. Pros never pay per lead: when paid plans start, it will be one simple flat subscription.")}</p>
      <h2 className="h3" id="contacts">{tr("Your name, phone and address")}</h2><p className="mu">{tr("Until a visit is confirmed, the pro sees your first name with one letter of the last name, your city and ZIP. Your full name, phone and address open with the confirmed visit; in a company they are seen by its office and the technician who comes. A call-back request carries your phone at once, so the pro can call.")}</p>
      <h2 className="h3">{tr("What we check")}</h2><p className="mu">{tr("Each pro page shows what NovaFides checked and when. A new pro is shown right away with the label “New · not checked yet” until we review the profile; the page then lists what we checked (ID, license, insurance) with the date. A CSLB license is shown only after we check it in the official CSLB database; until then the pro takes only jobs under $1,000 total (labor and materials), with no permit. When we see that a license is no longer active, its mark goes. One person, one profile. Deleting a profile does not erase its reviews.")}</p>
      <h2 className="h3" id="reviews">{tr("Reviews")}</h2><p className="mu">{tr("Only clients with a finished job they confirmed can review, once per job. You choose an overall star rating; rating the five skills (punctuality, workmanship, cleanliness, communication and pricing transparency) is optional. Honest negative reviews are never removed. Pros may post one calm public reply of up to 600 characters, shown with its date. Reviews that are fake, abusive or not about the job can be reported to a moderator. The writer of a hidden review is told why.")}</p>
      <p className="mu">{tr("The one exception stands apart: “Work outside NovaFides” on a pro’s page. There past clients of the pro, who came by the pro’s own link, tell about jobs done before or outside NovaFides. We did not check those jobs, and these reviews do not change the rating.")}</p>
      <h2 className="h3" id="client-ratings">{tr("Pros rate clients too, privately")}</h2><p className="mu">{tr("After a finished job the pro rates the client on three points: kept agreements, access to the work area and payment. These ratings are never shown on public pages, and the client does not see them. The pro or the company office that has a visit of this client reads the average and the number of jobs, without names, until the job is done; the NovaFides team can read them too. The client's review of the pro is published once the pro has rated the client, or 14 days after the review was written, whichever comes first, so neither side writes in answer to the other.")}</p>
      <h2 className="h3" id="photos">{tr("Photos of your home")}</h2><p className="mu">{tr("Photos the pro takes during a job stay in the order: only you, the pro, the company’s office and the NovaFides team see them. They go on the pro’s page only if you say yes on the order, and you can change your mind later.")}</p>
      <h2 className="h3" id="rating">{tr("How the rating works")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("Every review stays visible, including negative ones.")}</li>
        <li>{tr("An honest one-off negative review counts in full.")}</li>
        <li>{tr("If an author rates many pros much lower (or higher) than all other clients rate the same pros, those reviews count 25%.")}</li>
        <li>{tr("If an author praises one pro and gives very low marks to several others that everyone else rates well, their reviews do not count until a moderator checks them.")}</li>
        <li>{tr("A low review where the problem was resolved with the pro counts 50%.")}</li>
        <li>{tr("Such reviews are shown in a separate section with the reason. A person makes the final decision.")}</li>
        <li>{tr("The star average shows once three reviews count in it. Before that, a page shows how many reviews there are.")}</li>
        <li>{tr("Search order uses a cautious score: a pro with one 5-star review does not jump ahead of a pro with forty 4.9 reviews.")}</li>
        <li>{tr("Readers can mark a review as helpful.")}</li>
      </ul>
      {/* The level on a pro page links here: what counts, and that it cannot be bought (lib/levels.ts levelOf). */}
      <h2 className="h3" id="levels">{tr("Pro levels")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("A level shows once a pro has 20 finished NovaFides jobs and 10 reviews.")}</li>
        <li>{tr("Rising Pro: the first level.")}</li>
        <li>{tr("Silver Pro: 60 or more jobs on NovaFides and a rating of 4.6 or higher.")}</li>
        <li>{tr("Gold Specialist: 150 or more jobs on NovaFides and a rating of 4.8 or higher.")}</li>
        <li>{tr("Only jobs finished through NovaFides and their reviews count. A level cannot be bought.")}</li>
      </ul>
      <h2 className="h3" id="license">{tr("License shown everywhere")}</h2><p className="mu">{tr("A pro with a checked CSLB license shows the number in the profile, in posts and in every quote, with a link to the state record. A pro without a license is marked “No contractor license” and cannot send a quote of $1,000 or more.")}</p>
      <h2 className="h3" id="messages">{tr("Messages")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("The client always writes first. A pro cannot write or call a client who did not contact them.")}</li>
        <li>{tr("Be polite: no insults, threats or pressure.")}</li>
        <li>{tr("Never pay with gift cards, and do not send money to a person you have not met. NovaFides never calls or writes to ask for money or for your sign-in code. Type the code only on this site.")}</li>
        <li>{tr("No advertising of other services and no messages unrelated to the job.")}</li>
        <li>{tr("Agree on the price in a quote on the site: then both sides have the same record if something goes wrong.")}</li>
      </ul>
      {/* The forms and the "Report" pages link here (components/OpenText.tsx, RulesLine.tsx). */}
      <h2 className="h3" id="community">{tr("Posts, comments, questions and the Pro Lounge")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("Be kind. No rude words, threats or hate, in any language.")}</li>
        <li>{tr("No phone numbers, emails or street addresses, your own or anyone else’s. Write to each other privately on the site.")}</li>
        <li>{tr("No advertising, no spam and no tricks for money.")}</li>
        <li>{tr("Give only safe advice. A gas smell, sparks, smoke or a burst pipe: safety and 911 first, comments later.")}</li>
        <li>{tr("Press “Report” beside anything that breaks these rules. A person, not a program, looks at it within 3 business days. The writer does not learn who reported it.")}</li>
        <li>{tr("If something of yours is removed, you see the reason and can ask once to look again. A person answers within 3 business days.")}</li>
        <li>{tr("You can block a person: on their page, in a chat or when you report them. They are not told. They can no longer write to you, comment on your posts, answer your questions, ask to be friends or send you new requests. Visits already booked stay.")} {tr(BLOCK_PROS)}</li>
      </ul>
      <h2 className="h3" id="problems">{tr("If something goes wrong")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("Open the order and press “Report a problem”. The other side sees it and has 48 hours to answer.")} {tr("A report about behavior is seen only by the NovaFides team.")}</li>
        <li>{tr("If you cannot agree, a NovaFides moderator looks at the chat, the quote and the photos, answers within 3 business days and writes the result in the order.")}</li>
        <li>{tr("NovaFides is not a party to your agreement and does not refund money. For work by a licensed contractor you can also file a complaint with CSLB; a licensed contractor carries a bond.")}</li>
      </ul>
      <h2 className="h3" id="limits">{tr("Warnings, stops and removal")}</h2>
      <ul className="mu" style={{ lineHeight: 1.6 }}>
        <li>{tr("Warning with the reason: rude messages, wrong information in a profile, a first no-show.")}</li>
        <li>{tr("Stop of a pro’s or a company’s page: repeated warnings, advertising, pressure to change a review. The page is hidden, visits that have not begun are closed and their clients are told. The pro sees the reason, corrects it and can ask for another check, once a day.")} {tr("The open quotes of a stopped pro are closed too, and their clients are told.")} {tr("When a company’s technician is stopped, their visits that have not begun go back to the company’s office.")}</li>
        <li>{tr("Removal: fake reviews, a false license or identity, threats, fraud, unsafe behavior at a visit.")}</li>
        <li>{tr("You can appeal any decision by email. A person, not a program, reads the appeal and answers within 3 business days.")}</li>
      </ul>
      <h2 className="h3">{tr("Companies")}</h2><p className="mu">{tr("If you choose a technician, the company cannot replace them without your OK. There are three exceptions: the technician no longer works there, NovaFides stopped the technician’s page, or you asked for another one yourself. If the office assigned the technician, it may change them. Each time you get a notification with the new name.")}</p>
      <h2 className="h3">{tr("Handyman limits")}</h2><p className="mu">{tr("In California, a person without a contractor license may only take jobs under $1,000 total (labor and materials), that need no building permit and with no hired workers. A bigger job cannot be split into small ones.")}</p>
      <h2 className="h3">{tr("Prices for pros")}</h2><p className="mu">{tr("During the launch NovaFides is free for pros and clients. When a subscription for pros is introduced, we will announce it at least 30 days in advance by email and in every pro account, with the exact start date and price. Nothing is charged without that notice. Pros who join during the launch will be offered better terms than later sign-ups; the details come in that same notice. For clients, searching and booking stay free.")}</p>
    </div></section>
  );
}
