'use client';
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState } from 'react';
import { UndoBar, useUndo } from './Undo';
import { sendQuote } from '@/app/orders/actions';
import { careful } from '@/lib/careful';
import { newKey, unsent } from '@/lib/drafts';
import { fingerprint as print } from '@/lib/fingerprint';
import { intoSight } from '@/lib/in-sight';
import { LINE_KINDS, type QuoteLine } from '@/lib/orders';
import { parseMoney, usd, usdShort } from '@/lib/money';
import { PAGE_STOPPED } from '@/lib/stopped';
import { dayWords, pacificToday } from '@/lib/time';
import { lengthChoices, lengthWords } from '@/lib/visit-length';
import ActionForm from './ActionForm';
import Disclaimer from './Disclaimer';
import { useLang, useT } from './I18n';
import { CA_PRO_NOTE } from '@/lib/legal-short';
import { DEAL_WHY, TEXT_NEG, reviewDeal } from '@/lib/text-rules';

type Opt = { id: string; label: string; name?: string; price?: number | null; licensed?: boolean;
  /** "per hour", "each": the price is for one hour or one piece, so it is said beside the lines and never written in as the sum of
   *  the job ('': for one or for the whole job, the page cannot tell). null or absent: the price of the whole job. */ unit?: string | null };
/** An open job with this client. `agreed`: a quote for it was accepted; until then the client's order says the price comes in the quote.
 *  `now`: the quote the next one takes the place of (the newest one accepted or still waiting): the form starts from its lines.
 *  `hours`: how long the visit stands in the calendar (null: nobody said). `fee`, `urgent`: the visit fee and the fee of an urgent visit the client read when asking for it. */
type Job = Opt & { agreed?: boolean; svc?: string | null; now?: OpenQuote | null; hours?: number | null; fee?: number | null; urgent?: number | null };
/** An open quote for a new job in this chat: a new one either replaces it ("new version") or is another job. */
export type OpenQuote = { id: string; /** 'sent' = waits for the client's answer, 'accepted' */ status?: string; title: string; total: number; version: number; lines: QuoteLine[]; includes: string | null; notes: string | null; service?: string | null; permit?: boolean | null; hours?: number | null; duration?: string | null; validUntil?: string | null };
/** `hrs`: the length chosen (0104); `duration`: the words of a quote or a draft from before it, only shown beside the choice. */
type Extra = { service: string; booking: string; replace: string; includes: string; notes: string; duration: string; hrs: string; valid_until: string; permit: string };
const NONE: Extra = { service: '', booking: '', replace: '', includes: '', notes: '', duration: '', hrs: '', valid_until: '', permit: '' };
/** A line as typed: the amount stays text until it is sent ("12." on the way to "12.50" keeps its point). */
type Line = { kind: QuoteLine['kind']; label: string; amt: string };
const FRESH: Line[] = [{ kind: 'labor', label: '', amt: '' }, { kind: 'material', label: '', amt: '' }];
// A send: its title, when it was first sent (at), the quotes in the chat before it, its key (id), and when it was last
// sent with that key (last: the 2 minutes for sending it again with the same key count from there, Codex Part 6 review 33).
type Sending = { title: string; at: number; before?: string[]; id?: string; last?: number };
// a send of the last 2 minutes in the shared list (QuoteForm): its key, a fingerprint of the form it sent (not its text:
// the list stays in the browser), when it was first and last sent
type Sent = { id: string; form: string; at: number; last: number };
// What choosing a quote wrote into the form (pickReplace compares the form with it)
type Fill = { title: string; lines: Line[]; includes: string; notes: string; service: string; permit: string; duration: string; hrs: string; valid_until: string };
// A quote in the chat (key: the key of the send that made it, for the pro's own quotes)
type Recent = { id: string; title: string; at: string; key?: string | null };
type QDraft = { title?: string; lines?: (Partial<Line> & { amount?: number })[]; ex?: Partial<Extra>; swap?: string; base?: Fill; sending?: Sending };
const signed = (l: Line, v: number) => (l.kind === 'discount' ? -1 : 1) * v;
// California rules for licensed contractors (B&P 7159.5, 7159.10-7159.14), shown as hints while the quote is written.
// A trip, call-out or inspection fee is a "service charge": a job of $750 or less may have only one.
const TRIPISH = /trip|call[- ]?out|service (call|charge|fee)|inspection|diagnos|visit fee|dispatch|travel/i;
// Money asked before the work: a deposit, a down payment, "up front", "before work starts", "due at booking", "upon
// acceptance", a sum "down" ("50% down", not a price brought "down to $900" or "down from" an earlier one) (Codex Part 6
// review 12), money due, paid or required "when you book" or "to book" (Codex Part 6 review 13; not "save $50 when you
// book", a lower price), also with the sum in between: "pay $500 to book", "we charge 50% when you book" (Codex Part 6
// review 14), "to schedule your visit", "to hold your spot", "before we arrive", "a $200 payment holds your spot", a
// booking fee (Codex Part 6 review 15), "$500 due before we arrive", "pay $500 today", "pay $500 now and the rest when
// done" (not "pay $900 today when the job is done") (Codex Part 6 review 16), "before arrival", "before our crew
// arrives"; a sum or a payment due before arrival, not "access is needed before the technician arrives" (Codex Part 6
// review 17), also "due in full before arrival"; "advance" only when it is money: "an advance of $300", "a $300
// advance", "advance payment", "pay in advance", "$300 in advance", "paid in advance", "In advance: $80", not "24 hours
// advance notice", "let us know a day in advance" or "book in advance" (Codex Part 6 review 18); "we require 50% of the
// total in advance", "$300 for materials in advance", not "payment is not required in advance" (Codex Part 6 review
// 19), nor "payment in advance won't be required" (Codex Part 6 review 20). A sentence that says the opposite ("No
// deposit needed", "A deposit is not required": NOT_ASKED below, Codex Part 6 review 21) does not count. A sum right
// before "to book", "to reserve your spot" or "to get started" asks it too: "$200 to book, $800 on completion", not "$50
// to start with" (Codex Part 6 review 23); "$200 to book with us", "50% to schedule the work", not a later stage: "$920
// to start the second phase", "to begin phase two" (Codex Part 6 review 24); money due "when you sign the contract", "$300 when the contract is signed",
// "before any work is done", "before the work is started", not "before starting any work on phase two" (Codex Part 6 review 33); not
// "when you sign off on the finished work", "$300 due before any work is done in phase two", and "the second floor" is a place,
// not a later stage (Codex Part 6 review 34), so is "the second-floor bathroom"; "$300 must be paid before any work is done in
// phase two" is a later stage, "before any work is done in the second week of June" is not, and neither is signing a paper of
// the end of the job: "$1400 when you sign the completion form", while "the final contract" is signed before it (Codex Part 6
// review 35). "Before we start work in the second week of June" and "in the second half of July" name days for the work, while
// "the second half of the job" and "the last week of the job" are later stages, also in "before work begins in phase two" and
// "to start in the second half"; "when the final contract is signed" asks money before the work, signing "the final lien
// waiver" does not (Codex Part 6 review 36); "this month" and "next year" are times of the calendar, "this project" is not;
// nor does signing "the unconditional waiver and release on final payment" or "the certificate of substantial completion"
// (Codex Part 6 review 37); "due on acceptance" asks money before the work, "due on acceptance of the completed work" does
// not (Codex Part 6 review 38), nor "... of the work", "... of the repairs", "... of the installation", while the
// acceptance of a repair quote or of a work order does (Codex Part 6 review 39). Money due, or a sum, "after", "once", "when" or
// "upon" the quote, estimate, proposal, contract, agreement or bid is approved, accepted or signed asks it before the work
// too: "$300 due after you sign the contract", "... after the contract is signed", "... once you approve the estimate", "...
// upon approval of the estimate", "pay $300 after signing", not a later stage ("... for phase two"), nor a bare "after approval"
// or "once you approve" (it may be the approval of the finished work; in a range START still reads it) (Codex Part 6
// review 40); also "... when the customer approves the estimate", "... when the homeowner signs the contract", "... upon
// quote acceptance", "... upon contract approval"; the later-stage words are read after the paper's name too ("... after
// signing the contract for phase two", "... upon signing for phase two"), and the papers of the job's end may name the job
// first ("... after signing the job completion form") (Codex Part 6 review 41); "a contract", "the service agreement",
// "the service contract" and "the work order" are papers of the start too; a stage named before the paper ("... upon signing
// the phase two contract") and "upon acceptance of the estimate for the second phase" are later stages; "the certificate
// of job completion" is a paper of the end (Codex Part 6 review 42); the job's end after the paper or the signing words
// is a later stage too: "... when the customer signs the work order upon completion", "... at the end of the job", "...
// after the job is done" (Codex Part 6 review 43); the end of a first step is not the job's end ("... after we complete the
// initial inspection", "... once we finish taking measurements"), and "once we're done" is (Codex Part 6 review 44); any
// name before the first step's noun ("the roof inspection"), not "final"; "making the repairs" and "doing the work" are the
// job (Codex Part 6 review 45); a linking word ends that name ("the work per plans", "the repairs as bid" are the job), and
// "preparing the estimate" or "writing up the estimate" is a first step; paying "at time of booking", "upon scheduling the
// installation" or "when you schedule your first visit" is before the work, not "upon scheduling the final inspection"
// (Codex Part 6 review 46); "the on-site inspection" keeps its name, "when you schedule for next week" is before the work,
// "your follow up appointment" is a later one (Codex Part 6 review 47); "the initial walk through" is a first step, "the
// next phase" a later stage, and booking a later visit is like scheduling it: "when you book your follow-up appointment"
// (Codex Part 6 review 48); "for last-minute moves" is a rush job, not the last stage (Codex Part 6 review 49).
const ADVANCE = /(deposit|down\s?payment|up\s?front|\badvance\s+(payment|payments|deposit|fee|fees|charge|charges|billing|invoice|money|sum)\b|\badvance\s+((is|was|will\s+be)\s+)?(required|needed|due|payable)\b|^\s*(in\s+)?advance\s*:\s*(\$\s?\d|\d)|\badvance\s+of\s+(\$\s?\d|\d)|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s+advance\b|((\b(pay|pays|paid|paying|payment|payments|bill|bills|billed|billing|charge|charges|charged|charging|collect|collects|collected|collecting|money|cash|funds)\b|\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)((?!\b(if|when|whenever|unless|after|cancel\w*|reschedul\w*|notice|call|let|know|book\w*|schedul\w*|tell|not|no|never|without)\b|n['’]t\b)([^.,;:!?]|[.,]\d)){0,30}?|\bhalf\s+((of\s+)?(the\s+)?(total|price|amount|cost|job|bill)\s+)?(is\s+)?((due|payable|paid|required|needed)\s+)?|\b(due|payable|paid|prepaid|collected|charged|billed)\s+(in\s+full\s+)?)\bin\s+advance\b(?!\s+((is|are|was|will\s+be)\s+(not|never)|will\s+(not|never)\s+be|(does|do)\s+not)\b|\s+(isn|aren|wasn|won|doesn|don)['’]?t\b)|pre-?pay(ment)?|retainer|(paid|payment|pay)\s+(in\s+full\s+)?before\b(?!\s+(any\s+(work|labor)\s+(is|has\s+been|gets|can\s+be)\s+(done|performed|started|begun|commenced|carried\s+out)|(the\s+)?(work|job|project)\s+(is|has\s+been|gets|can\s+be)\s+(started|begun|commenced|performed))\b|(\s+(the\s+|any\s+)?(work|job|project|we|i|(the|our|your|my)\s+(crew|tech|technician|team|plumber|pro))\s+(can\s+)?(start|starts|begin|begins|starting|gets?\s+started|getting\s+started)|\s+(starting|beginning|getting\s+started))?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b))|(before|prior\s+to)\s+(the\s+|any\s+)?(work|job|project|we|i|(the|our|your|my)\s+(crew|tech|technician|team|plumber|pro))\s+(can\s+)?(start|starts|begin|begins|starting|gets?\s+started|getting\s+started)\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b)|(before|prior\s+to)\s+(starting|beginning|getting\s+started|we\s+start|i\s+start)\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b)|(before|prior\s+to)\s+(the\s+)?(start|beginning)\s+of\s+(the\s+|any\s+)?(work|job|project)\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b)|(before|prior\s+to)\s+(any\s+(work|labor)\s+(is|has\s+been|gets|can\s+be)\s+(done|performed|started|begun|commenced|carried\s+out)|(the\s+)?(work|job|project)\s+(is|has\s+been|gets|can\s+be)\s+(started|begun|commenced|performed))\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b)|\b(at|on|upon)\s+(the\s+)?(time\s+of\s+)?(contract\s+)?signing\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b)(?!(\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b|\s+(upon|on|after|at|following)\s+(the\s+)?((substantial|final|successful)\s+)?((job|work|project|install(ation)?|repair)\s+)?(completion|finish|close-?out)\b(?!\s+of\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+(at|by|near|toward|towards)\s+the\s+(very\s+)?end\s+of\s+(the\s+|this\s+|your\s+|our\s+)?(job|work|project|visit|install(ation)?|repairs?)\b|\s+(after|once|when)\s+(the\s+|this\s+|your\s+|our\s+|all\s+(the\s+)?)?(job|work|project|install(ation)?|repairs?)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+|was\s+|were\s+|gets\s+|get\s+)?(all\s+)?(done|finished|complete|completed|over)\b|\s+(after|once|when)\s+(we|i)(\s+(finish|complete|wrap\s+up|are\s+(all\s+)?(done|finished|through)|am\s+(all\s+)?(done|finished|through)|have\s+(finished|completed))|\s*['’](re|m)\s+(all\s+)?(done|finished|through)|\s*['’]ve\s+(finished|completed))\b(?!(\s+with)?(\s+((measuring|inspecting|checking|reviewing|looking|testing|diagnosing|assessing|surveying|drawing|designing|planning|scoping)\b|(taking|doing|making|getting|pulling|filing|running|preparing|writing(\s+up)?|drafting|drawing\s+up|putting\s+together|finalizing|submitting)\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b))|\s+(after|upon|on|at|following)\s+(the\s+)?final\s+(walk-?through|inspection|sign-?off)\b)|\s+((of|for)\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((phase|stage|part|step|section|portion|round)\s+(two|three|2|3|ii|iii)|(second|2nd|third|3rd|final|last|next|following|remaining)\s+(phase|stage|part|step|section|portion|round))\s+((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)|\b(due|payable|paid|pay|collected|charged|billed|required|needed)\s+(in\s+full\s+)?(when|once|as\s+soon\s+as)\s+((you|we|both\s+of\s+us)(\s+have|['’]ve)?\s+sign(ed)?\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b)|signing\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b)|(the\s+|this\s+|our\s+|your\s+)?((final\s+)?(contract|agreement|estimate|quote|proposal)|paperwork)\s+(is|has\s+been|gets|was)\s+signed\b(?!\s+off\b))(?!(\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b|\s+(upon|on|after|at|following)\s+(the\s+)?((substantial|final|successful)\s+)?((job|work|project|install(ation)?|repair)\s+)?(completion|finish|close-?out)\b(?!\s+of\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+(at|by|near|toward|towards)\s+the\s+(very\s+)?end\s+of\s+(the\s+|this\s+|your\s+|our\s+)?(job|work|project|visit|install(ation)?|repairs?)\b|\s+(after|once|when)\s+(the\s+|this\s+|your\s+|our\s+|all\s+(the\s+)?)?(job|work|project|install(ation)?|repairs?)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+|was\s+|were\s+|gets\s+|get\s+)?(all\s+)?(done|finished|complete|completed|over)\b|\s+(after|once|when)\s+(we|i)(\s+(finish|complete|wrap\s+up|are\s+(all\s+)?(done|finished|through)|am\s+(all\s+)?(done|finished|through)|have\s+(finished|completed))|\s*['’](re|m)\s+(all\s+)?(done|finished|through)|\s*['’]ve\s+(finished|completed))\b(?!(\s+with)?(\s+((measuring|inspecting|checking|reviewing|looking|testing|diagnosing|assessing|surveying|drawing|designing|planning|scoping)\b|(taking|doing|making|getting|pulling|filing|running|preparing|writing(\s+up)?|drafting|drawing\s+up|putting\s+together|finalizing|submitting)\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b))|\s+(after|upon|on|at|following)\s+(the\s+)?final\s+(walk-?through|inspection|sign-?off)\b)|\s+((of|for)\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((phase|stage|part|step|section|portion|round)\s+(two|three|2|3|ii|iii)|(second|2nd|third|3rd|final|last|next|following|remaining)\s+(phase|stage|part|step|section|portion|round))\s+((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)(\s+(payment|deposit|fee|charge))?\s+(when|once|as\s+soon\s+as)\s+((you|we|both\s+of\s+us)(\s+have|['’]ve)?\s+sign(ed)?\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b)|signing\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b)|(the\s+|this\s+|our\s+|your\s+)?((final\s+)?(contract|agreement|estimate|quote|proposal)|paperwork)\s+(is|has\s+been|gets|was)\s+signed\b(?!\s+off\b))(?!(\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b|\s+(upon|on|after|at|following)\s+(the\s+)?((substantial|final|successful)\s+)?((job|work|project|install(ation)?|repair)\s+)?(completion|finish|close-?out)\b(?!\s+of\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+(at|by|near|toward|towards)\s+the\s+(very\s+)?end\s+of\s+(the\s+|this\s+|your\s+|our\s+)?(job|work|project|visit|install(ation)?|repairs?)\b|\s+(after|once|when)\s+(the\s+|this\s+|your\s+|our\s+|all\s+(the\s+)?)?(job|work|project|install(ation)?|repairs?)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+|was\s+|were\s+|gets\s+|get\s+)?(all\s+)?(done|finished|complete|completed|over)\b|\s+(after|once|when)\s+(we|i)(\s+(finish|complete|wrap\s+up|are\s+(all\s+)?(done|finished|through)|am\s+(all\s+)?(done|finished|through)|have\s+(finished|completed))|\s*['’](re|m)\s+(all\s+)?(done|finished|through)|\s*['’]ve\s+(finished|completed))\b(?!(\s+with)?(\s+((measuring|inspecting|checking|reviewing|looking|testing|diagnosing|assessing|surveying|drawing|designing|planning|scoping)\b|(taking|doing|making|getting|pulling|filing|running|preparing|writing(\s+up)?|drafting|drawing\s+up|putting\s+together|finalizing|submitting)\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b))|\s+(after|upon|on|at|following)\s+(the\s+)?final\s+(walk-?through|inspection|sign-?off)\b)|\s+((of|for)\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((phase|stage|part|step|section|portion|round)\s+(two|three|2|3|ii|iii)|(second|2nd|third|3rd|final|last|next|following|remaining)\s+(phase|stage|part|step|section|portion|round))\s+((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)|\bdue\s+(today|now)|\b(at|on|upon)\s+((the\s+)?time\s+of\s+)?((booking|scheduling)\b(?!\s+((of|for)\s+)?(the\s+|your\s+|our\s+|a\s+|an\s+)?((second|2nd|third|3rd|final|last(?![\s-]+minute\b)|closing|remaining|follow[\s-]?up|return)\b|(phase|stage|part|step)\s+(two|three|2|3|ii|iii)\b|next\s+(phase|stage|part|step)\b))|acceptance\b(?!(\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b|\s+(upon|on|after|at|following)\s+(the\s+)?((substantial|final|successful)\s+)?((job|work|project|install(ation)?|repair)\s+)?(completion|finish|close-?out)\b(?!\s+of\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+(at|by|near|toward|towards)\s+the\s+(very\s+)?end\s+of\s+(the\s+|this\s+|your\s+|our\s+)?(job|work|project|visit|install(ation)?|repairs?)\b|\s+(after|once|when)\s+(the\s+|this\s+|your\s+|our\s+|all\s+(the\s+)?)?(job|work|project|install(ation)?|repairs?)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+|was\s+|were\s+|gets\s+|get\s+)?(all\s+)?(done|finished|complete|completed|over)\b|\s+(after|once|when)\s+(we|i)(\s+(finish|complete|wrap\s+up|are\s+(all\s+)?(done|finished|through)|am\s+(all\s+)?(done|finished|through)|have\s+(finished|completed))|\s*['’](re|m)\s+(all\s+)?(done|finished|through)|\s*['’]ve\s+(finished|completed))\b(?!(\s+with)?(\s+((measuring|inspecting|checking|reviewing|looking|testing|diagnosing|assessing|surveying|drawing|designing|planning|scoping)\b|(taking|doing|making|getting|pulling|filing|running|preparing|writing(\s+up)?|drafting|drawing\s+up|putting\s+together|finalizing|submitting)\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b))|\s+(after|upon|on|at|following)\s+(the\s+)?final\s+(walk-?through|inspection|sign-?off)\b)|\s+((of|for)\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((phase|stage|part|step|section|portion|round)\s+(two|three|2|3|ii|iii)|(second|2nd|third|3rd|final|last|next|following|remaining)\s+(phase|stage|part|step|section|portion|round))\s+((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b))\b(?!\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(((completed|finished|final)\s+)?(work|repairs?|install\w*)|(completed|finished|final)\s+(job|project))\b(?!\s+(orders?|quotes?|estimates?|proposals?|contracts?|agreements?|bids?|authorization)\b))|(\$\s?\d[\d,]*(\.\d+)?|\d(\.\d+)?\s?%)\s+down\b(?!\s+(to\s+\$|from\b))|\b(due|pay|paid|payable|required|needed|charged|collected)\s+(when\s+(you\s+|we\s+)?((book(ing)?|schedul(e|ing))\b(?!\s+((of|for)\s+)?(the\s+|your\s+|our\s+|a\s+|an\s+)?((second|2nd|third|3rd|final|last(?![\s-]+minute\b)|closing|remaining|follow[\s-]?up|return)\b|(phase|stage|part|step)\s+(two|three|2|3|ii|iii)\b|next\s+(phase|stage|part|step)\b)))|to\s+(book|reserve)|to\s+(schedule|hold|secure|confirm|lock\s+in)\s+(in\s+)?(your|the|a|an|our)\s+((first|initial)\s+)?(visit|date|day|spot|slot|appointment|booking|time|place|work|job))\b|\b(pay|due|charge|charged|collect|collected|take|require|need|needs)\s+((a|an|the)\s+)?(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s+((now|today|upfront)\s+)?(when\s+(you\s+|we\s+)?((book(ing)?|schedul(e|ing))\b(?!\s+((of|for)\s+)?(the\s+|your\s+|our\s+|a\s+|an\s+)?((second|2nd|third|3rd|final|last(?![\s-]+minute\b)|closing|remaining|follow[\s-]?up|return)\b|(phase|stage|part|step)\s+(two|three|2|3|ii|iii)\b|next\s+(phase|stage|part|step)\b)))|to\s+(book|reserve|schedule|hold|secure|confirm|lock\s+in|(start|begin|get\s+started)\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b))|(at|on|upon)\s+booking|before\s+((we|i|(the|our|your)\s+(crew|tech|technician|team|plumber|pro))\s+(arrive|arrives|come|comes|show\s+up|shows\s+up)|arrival))\b|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)(\s+(payment|fee|charge))?\s+(((is|are|will\s+be)\s+)?(due|required|needed|payable)\s+)?to\s+(book|reserve|(schedule|hold|secure|confirm|lock\s+in)\s+(in\s+)?(your|the|a|an|our)\s+((first|initial)\s+)?(visit|date|day|spot|slot|appointment|booking|time|place|work|job)|schedule(?=\s*([,.:)]|$)|\s+(with\s+us|it|this|that|now|today|and|then|but|plus)\b)|(start|begin)\b(?!-|\s+with\b|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b)|get\s+started\b(?!\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b))\b|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s+(payment|fee|charge)\s+(holds|reserves|secures|confirms|locks\s+in|books)\b|\b(booking|reservation|scheduling)\s+(fee|charge|payment)\b|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%|\b(payment|deposit|fee|amount|total|balance))\s+(in\s+full\s+)?((is|are|will\s+be)\s+)?(due|payable|required|needed)\s+(in\s+full\s+)?before\s+((we|i|(the|our|your)\s+(crew|tech|technician|team|plumber|pro))\s+(arrive|arrives|come|comes|show\s+up|shows\s+up)|arrival)\b|\bpay\s+((a|an|the)\s+)?(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s+(now|today)\b(?!\s*,?\s*(or|when|once|after|upon|as\s+soon|at\s+the\s+end|on\s+completion)\b)|(\b(due|payable|paid|pay|collected|charged|billed)\s+(in\s+full\s+)?(after|upon|on|at|when|once|with|as\s+soon\s+as)\s+|(\b(pay|pays|charge|charges|collect|collects|take|takes|require|requires|need|needs|bill|bills|ask|asks)\s+((a|an|the)\s+)?(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)(\s+(payment|deposit|fee|charge))?|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)(\s+(payment|deposit|fee|charge))?\s+((is|are|will\s+be)\s+)?(due|payable|paid|required|needed|collected|charged|billed)(\s+in\s+full)?|(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s+(payment|deposit|fee|charge))\s+(after|upon|on|at|when|once|with|as\s+soon\s+as)\s+)(((you|we|they|the\s+client|client|the\s+customer|customer|the\s+owner|owner|the\s+homeowner|homeowner|both\s+parties)\s+)?((approve|accept|sign|confirm)s?|agrees?\s+to|signs?\s+off\s+on)\s+(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)|(you|we|they|the\s+client|client|the\s+customer|customer|the\s+owner|owner|the\s+homeowner|homeowner|both\s+parties)\s+signs?(?=\s*([.,;:!)]|$)|\s+(it|and|then|so|please|now|today|online|here|below)\b)|(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)\s+(is|has\s+been|was|gets|got)\s+(approved|accepted|signed|confirmed|agreed(\s+(to|upon))?)|((the|your|our)\s+)?((final|written)\s+)?(approval|acceptance|signing|signature)\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)|signing\s+off\s+on\s+(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)|(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)\s+(approval|acceptance|signing|signature)|signing\b(?!\s+off\b|\s+((for|of)\s+)?(the\s+|a\s+|an\s+|our\s+|your\s+|this\s+|that\s+)?(((final|conditional|unconditional)\s+){0,2}((job|work|project)\s+)?(completion|close-?out|closing|walk-?through|punch\s*list|lien\s+(release|waiver)s?|(lien\s+)?waivers?\s+and\s+releases?|(completed|finished)\s+(work|job|project))|final\s+(invoice|bill|paperwork|papers|inspection|sign-?off|approval|acceptance|certificate|form|documents?|release|waiver)s?|(certificate|form|letter|statement|notice)\s+of\s+((substantial|final)\s+)?(((job|work|project)\s+)?completion|final))\b))\b(?!(\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((final|written|signed)\s+)?((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b)?(\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(the\s+)?((second|2nd|third|3rd|final|last|remaining|rest|other)\b(?!(\s+|\s*[-–]\s*)(floor|story|storey|level)\b|\s+(contract|agreement|estimate|quote|proposal)\b|\s+(weeks?|weekends?|months?|quarters?|half|days?)\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(next|following)\s+(phase|stage|part|step|visit|section|portion|round)\b)|\s+((any\s+|the\s+|all\s+)?work(ing)?\s+(on|for|in)\s+)?((on|with)\s+)?(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii)\b|\s+(in|for|during)\s+(the\s+)?((second|2nd|third|3rd|final|last|remaining|next|following|other)\s+(phase|stage|part|step|visit|section|portion|round|half\b(?!\s+(of|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|the\s+(month|year|week)|(this|next)\s+(month|year|week|spring|summer|fall|autumn|winter)|\d{4})\b)|(week|day)s?\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(work|job|project))\b|(rest|remainder)\s+of\b)|\s+(in|for|during)\s+(phase|stage|part|step|section|portion|round|visit)\s+(two|three|2|3|ii|iii)\b|\s+(upon|on|after|at|following)\s+(the\s+)?((substantial|final|successful)\s+)?((job|work|project|install(ation)?|repair)\s+)?(completion|finish|close-?out)\b(?!\s+of\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+(at|by|near|toward|towards)\s+the\s+(very\s+)?end\s+of\s+(the\s+|this\s+|your\s+|our\s+)?(job|work|project|visit|install(ation)?|repairs?)\b|\s+(after|once|when)\s+(the\s+|this\s+|your\s+|our\s+|all\s+(the\s+)?)?(job|work|project|install(ation)?|repairs?)\s+(is\s+|are\s+|has\s+been\s+|have\s+been\s+|was\s+|were\s+|gets\s+|get\s+)?(all\s+)?(done|finished|complete|completed|over)\b|\s+(after|once|when)\s+(we|i)(\s+(finish|complete|wrap\s+up|are\s+(all\s+)?(done|finished|through)|am\s+(all\s+)?(done|finished|through)|have\s+(finished|completed))|\s*['’](re|m)\s+(all\s+)?(done|finished|through)|\s*['’]ve\s+(finished|completed))\b(?!(\s+with)?(\s+((measuring|inspecting|checking|reviewing|looking|testing|diagnosing|assessing|surveying|drawing|designing|planning|scoping)\b|(taking|doing|making|getting|pulling|filing|running|preparing|writing(\s+up)?|drafting|drawing\s+up|putting\s+together|finalizing|submitting)\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b)|\s+((the|this|our|your|my|an?|its|their)\s+)?((?!(final|last|closing|completion|and|or|but|nor|so|then|of|for|to|with|per|as|in|on|at|by|from|into|onto|under|over|about|after|before|during|within|without|through|via|like|than|plus|including|according|following|the|a|an|this|that|these|those|our|your|my|their|its|his|her|we|you|i|they|is|are|was|were|be|been|will|has|have|had)\b(?!-))[a-z][a-z-]*\s+){0,3}(inspections?|visits?|assessments?|surveys?|measurements?|walk[\s-]?throughs?|estimates?|consultations?|evaluations?|diagnos(is|tics?)|designs?|plans?|drawings?|paperwork|permits?|permitting|quotes?|bids?|proposals?|meetings?|tests?|testing)\b))|\s+(after|upon|on|at|following)\s+(the\s+)?final\s+(walk-?through|inspection|sign-?off)\b)|\s+((of|for)\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+|an?\s+)?((phase|stage|part|step|section|portion|round)\s+(two|three|2|3|ii|iii)|(second|2nd|third|3rd|final|last|next|following|remaining)\s+(phase|stage|part|step|section|portion|round))\s+((service\s+)?(contract|agreement)|work\s+order|quote|estimate|proposal|bid)s?\b))/i;
const NEG = new RegExp(TEXT_NEG, 'i');
// "Nothing" or "zero" as the money itself: "Nothing due upfront", "We charge nothing up front", "Nothing is due when you
// sign", "Zero down", "$0 down" ask no money (read over the words before the match and the match itself; "Nothing extra:
// $300 deposit due at signing" still asks it) (found with Codex Part 6 review 33).
const NOTHING = /\bnothing\s+((is|will\s+be|to\s+be)\s+)?(due|payable|paid|required|needed|charged|collected|to\s+pay|up\s?front|in\s+advance|down|before)\b|\b(charge|charges|pay|collect|ask|require|need)\s+nothing\b|\bzero\s+(down|due|up\s?front|deposit)\b|\$\s?0(\.00)?\s+(down|due|up\s?front|deposit)\b/i;
// The words right after that money which say it is not asked: "A deposit is not required", "An advance payment won't be
// needed", "Deposits are not charged", "Deposit: none" (Codex Part 6 review 21), "An upfront deposit is not required",
// "A deposit of $200 is not required", "Deposit not required" (Codex Part 6 review 22); "The deposit is not refundable"
// still asks one, and so do "A $200 deposit is not required until the day before your appointment" and "... unless you
// book a weekend" (asked later, or in some cases: Codex Part 6 review 23).
const NOT_ASKED = /^(s|es)?((\s+(payment|payments|deposit|deposits|fee|fees|money|charge|charges|amount|sum))?(\s+of\s+(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%))?\s+((is|are|was|were)\s+(not|never)|(isn|aren|wasn|weren)['’]?t|(will|would)\s+(not|never)\s+be|(won|wouldn)['’]?t\s+be|not)\s+(required|needed|necessary|charged|collected|expected|mandatory|asked)\b|\s+((does|do)\s+not|(doesn|don)['’]?t)\s+apply\b|\s*:\s*(none|no|not\s+(required|needed))\b)(?!,?\s+(until|till|til|unless|except)\b|,?\s+['’]til\b)/i;
// Words that join a second payment to the one before it ("$100 and another $200 up front"): the two are added up.
const MORE = /\b(another|additional|plus|extra)\b|\+/i;
// The words right after a sum that give it a later time to pay of its own ("$1,400 due upon delivery", "... in 30 days",
// "... at installation", "... on project completion", "... net 30", "... upon acceptance of the work", "... upon final
// acceptance"; Codex Part 6 reviews 36-39; "... upon your acceptance of the work", "... when you sign off on the work":
// review 40), and those that name it
// as the total or the rest ("... total", "... balance"). After the second of two sums with only a dash between them, either
// makes two payments, not a range ("Deposit $100 — $1,400 due upon delivery"); a time before the work keeps the range:
// "Deposit $100 - $300 due upon approval of this quote", "... due on receipt", "... due at signing" (Codex Part 6 review 37).
const PAY_LATE = /^\s*,?\s*((which|that)\s+)?((is|are|will\s+be)\s+)?((due|payable|paid|owed|collected|billed|invoiced|to\s+be\s+paid)\s+)?((up)?on\s+(the\s+)?((job|project|work|successful|substantial|final)\s+){0,2}(completion|delivery|install\w*|finish\w*|inspection|walk-?through)|at\s+(the\s+)?((job|project|work|final)\s+)?(completion|delivery|install\w*|finish\w*|end|inspection|walk-?through)|after\b|(when|once|as\s+soon\s+as)\s+(you|we|they|the\s+client|client|the\s+customer|customer|the\s+owner|owner|the\s+homeowner|homeowner)\s+signs?\s+off\s+on\s+(the\s+|this\s+|our\s+|your\s+)?((completed|finished|final)\s+)?(work|repairs?|install\w*|job|project)\b(?!\s+(orders?|quotes?|estimates?|proposals?|contracts?|agreements?|bids?|authorization)\b)|((up)?on|at)\s+(the\s+|your\s+|our\s+|their\s+|(the\s+)?(client|customer|owner|homeowner)['’]?s\s+)?(final\s+acceptance\b|acceptance\s+of\s+(the\s+|this\s+|our\s+|your\s+)?(((completed|finished|final)\s+)?(work|repairs?|install\w*)|(completed|finished|final)\s+(job|project))\b(?!\s+(orders?|quotes?|estimates?|proposals?|contracts?|agreements?|bids?|authorization)\b))|(when|once)\s+((the\s+)?(job|work|project)\s+is\s+|(we|you)['’]?re\s+|(we|you)\s+are\s+|it['’]?s\s+|it\s+is\s+)?(done|complete|completed|finished|installed|delivered)|(with)?in\s+\d+\s+(business\s+)?(days?|weeks?|months?)|net\s*-?\s*\d+|(by|before|until)\s+(the\s+)?(end|completion|final))\b/i;
const TOTAL = /^\s*,?\s*((which|that)\s+)?((is|are|will\s+be)\s+)?((due|payable|paid|owed|collected|billed|invoiced|to\s+be\s+paid)\s+)?(((for|as)\s+(the\s+)?)?(balance|remaining|remainder|rest|later|total|overall|altogether|final\s+(payment|installment|amount|bill|invoice))|in\s+total)\b/i;
// The second sum's own words that put it at the start of the job keep the range: the quote or the contract approved,
// accepted or signed, the job booked ("Deposit $100–$300 due after you approve the quote", "... due after signing", "...
// due upon final approval of the quote": Codex Part 6 review 38; also "... due after the contract is signed", "... after the
// client approves the quote", "... after you sign", "... after your approval", "... after signing off on the estimate":
// review 39); not the papers of the job's end ("after signing the final lien waiver"), the final approval of the work, nor
// "signing off on the completed work".
const START = /\b(after|upon|on|at|when|once|with)\s+(((you|we|the\s+client|client|customer|both\s+parties)\s+)?((approve|accept|sign|book|confirm)s?|agrees?\s+to|signs?\s+off\s+on)\s+(the\s+|this\s+|our\s+|your\s+|my\s+)?((final|written|signed)\s+)?(quote|estimate|proposal|contract|agreement|bid)|(you|we|the\s+client|client|customer|both\s+parties)\s+((approve|accept|sign|book|confirm)s?|agrees?)(?=\s*([.,;:!)]|$)|\s+(it|and|then|so|please|now|today|online|here|below)\b)|(the\s+|this\s+|our\s+|your\s+|my\s+)?((final|written|signed)\s+)?(quote|estimate|proposal|contract|agreement|bid)\s+(is|has\s+been|was|gets|got)\s+(approved|accepted|signed|booked|confirmed|agreed(\s+(to|upon))?)|((the|your|our)\s+)?((final|written)\s+)?(approval|acceptance|signing|signature)\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+|my\s+)?((final|written|signed)\s+)?(quote|estimate|proposal|contract|agreement|bid)|signing\s+off\s+on\s+(the\s+|this\s+|our\s+|your\s+|my\s+)?((final|written|signed)\s+)?(quote|estimate|proposal|contract|agreement|bid)|((the|your|our|my)\s+)?(approval|acceptance|signing|booking|confirmation)(?!\s+off\b)(?!\s+(of\s+)?(the\s+|this\s+|our\s+|your\s+)?((final|completion|completed|finished|lien|waiver|release|certificate|walk|punch|inspection)\b|(work|job|project|repairs?|install\w*)\b(?!\s+(orders?|quotes?|estimates?|proposals?|contracts?|agreements?|bids?|authorization)\b))))\b/i;
// A part of a sentence about paying later ("balance on completion", "the rest when done", "$840 at the end of the job":
// Codex Part 6 review 22; "at the very end", "by the end", "on the last day of the job": review 23): its sums are not
// asked before the work.
// The words right after a sum that ask it by themselves ("$300 deposit", "$300 due at signing", "$300 required"): such a sum
// after a dash is not the upper end of a range of money saved (Codex Part 6 review 43); any payment word does that too:
// "$300 payment due at signing", "$300 initial payment", "$300 paid at signing", and so do the words of the time it is paid:
// "$300 at signing", "$300 upon signing", "$300 to get started" (Codex Part 6 review 44); also "$300 at the time of signing",
// "$300 non-refundable deposit", "$300 downpayment", "$300 in cash at signing" (Codex Part 6 review 45); also "$300 before we
// start", "$300 by check at signing", "$300 non-refundable booking fee" (Codex Part 6 review 46), "$300 before starting
// work", "$300 before we can start" (Codex Part 6 review 47).
const OWN_ASK = /^\s*(((initial|first|advance|up[\s-]?front|partial|starting|booking|scheduling|reservation|mobilization|materials?|down|deposit|cash|(non-?)?refundable|security|good[\s-]?faith|required|mandatory|service|trip|call-?out|start-?up|one-?time|flat)\s+)*(payments?|downpayments?|deposits?|retainers?|prepayments?|pre-payments?|installments?|advance|fees?|charges?)\b|(in|by|via|with)\s+(cash|check|cheque|(credit\s+|debit\s+)?card|zelle|venmo|paypal|wire(\s+transfer)?|bank\s+transfer)\b|before\s+(((we|i|you|they)\s+)?((can|could|will|may)\s+)?(start|begin|commence|get\s+started)|starting|beginning|commencing|getting\s+started|((any|the)\s+)?(work|job|project|installation)(\s+(starts|begins|commences))?)\b|((booking|service|trip|call-?out|scheduling|reservation|mobilization|materials?|start-?up)\s+)?(fees?|charges?)\b|cash\b|due\b|payable\b|paid\b|up[\s-]?front\b|in\s+advance\b|required\b|needed\b|total\b|((is|are|will\s+be|must\s+be|to\s+be|gets|get)\s+(due|required|needed|payable|paid|charged|collected|billed))\b|down\b(?!\s+(the|to\s+the)\b)|to\s+(start|book|schedule|begin|reserve|hold|secure|lock\s+in|confirm|get\s+started)\b|(at|upon|on)\s+((the\s+)?time\s+of\s+)?((contract|agreement)\s+)?(signing|signature|booking|acceptance|approval|scheduling)\b)/i;
const LATER = /\b(balance|remaining|remainder|rest|after|completion|complete|completed|finish|finished|done|final|later|(at|by)\s+the\s+(very\s+)?end|last\s+(day|visit|stage|phase|step|part|section|portion|round|week|payment|installment|instalment)|(second|next|2nd|third|3rd|following)\s+(phase|stage|part|step|visit|section|portion|round)|(second|2nd|third|3rd)\s+(day|week)|(phase|stage|part|step|section|portion|round|visit|day|week)\s+(two|three|2|3|ii|iii))\b/i;
// The words that name the money left to pay ("balance due on completion", "final payment on completion"), not only
// when to pay it ("when done").
// The words that name a payment only by its time: "at signing", "at time of booking", "upon scheduling" (no money word).
const WHEN_ONLY = /^(at|on|upon)\s+((the\s+)?time\s+of\s+)?((contract\s+)?signing|booking|scheduling)\b/i;
const BALANCE = /\b(balance|remaining|remainder|rest|final\s+(payment|installment|amount|bill|invoice))\b/i;
/** The money asked before the work in these words (null when none; amount null when no sum is named). Every sentence
 *  counts, in parts (split at commas, "and", "but", "then"...). A part asks money before the work when it names it
 *  ("deposit", "up front"...) and the words just before, in that part, do not say the opposite: in "No deposit today,
 *  but 30% up front tomorrow" the first part does not and the second does. A part that names no such money still
 *  brings its sums ("Deposit required, $500 at signing"), unless it speaks of paying later ("balance on completion") or
 *  another part names that money with its own sum: then its sums are the price of the work ("Deposit $80 and labor is
 *  $920").
 *  Of those sums the biggest one wins, in cents (the same deposit is often named twice: "10% ($200)", "5% or $500"),
 *  except a sum joined to the one before by "another", "additional", "plus", "extra" or "+", which is added to it (so is
 *  a sum in the next part when both parts name money before the work and "and" or "then" joins them, or when a heading
 *  with a colon names it for the whole list: "Up front: $80 for parts and $80 for labor", or when it opens or closes a
 *  list of sums each "for" something: "Deposit of $80 for parts and $80 for labor", "$80 for parts and $80 for labor up
 *  front"),
 *  also when it opens the next sentence ("Deposit $80. Another $80 up front.", or right after the sentence that asked
 *  one, with no other sum written after it: "Deposit $80. Another $80 for the parts."). A sum whose own words speak of paying
 *  later does not count ("$80 deposit plus $920 balance on completion"): the words up to the sums next to it, or up
 *  to the word joining them. A point inside a number ("$100.99") does not end a sentence (no look-behind: old iPhones
 *  cannot read it). */
function advanceAsk(text: string, total: number): { amount: number | null } | null {
  // carry: the last sum asked before the work in the sentence before; near: no other sum was written since (in that
  // sentence after it, or in a sentence between)
  let found = false; let most: number | null = null; let carry = 0; let near = false;
  // a sum written as money saved, right before it, is a lower price, not money asked: "Save $50 when you sign the contract",
  // "a discount of $50 when you sign" (found with Codex Part 6 review 40); it is left out of the sums too: "Save $200 when you
  // sign the contract with a $100 deposit" asks $100, "We'll save you $50 when you sign" asks nothing (Codex Part 6 review 41);
  // both ends of a range of money saved: "Save $200-$300 when you sign" asks nothing (Codex Part 6 review 42); a range is
  // two sums of one kind, the smaller first, the second with no words of its own that ask it (OWN_ASK): "Save $50 — $300
  // deposit due at signing" asks $300, "Save $200 — $100 deposit required" asks $100 (Codex Part 6 review 43); a sum right
  // before "off", "discount" or "rebate" too: "Get $300 off at time of booking" (Codex Part 6 review 47), and both ends of a
  // range of one kind there, the smaller first: "Get $200–$300 off at booking" (Codex Part 6 review 48)
  const saved = (s: string, at: number) => {
    const off = /(\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%)\s*(off|discount|rebate)\b/iy; off.lastIndex = at; if (off.test(s)) return true;
    const offs = /(\$\s?(\d[\d,]*(\.\d+)?)|(\d+(\.\d+)?)\s?%)\s*(-|–|—|to)\s*(\$\s?(\d[\d,]*(\.\d+)?)|(\d+(\.\d+)?)\s?%)\s*(off|discount|rebate)\b/iy;
    offs.lastIndex = at; const r = offs.exec(s);
    if (r && (r[4] != null) === (r[10] != null) && Number((r[2] ?? r[4]).replace(/,/g, '')) < Number((r[8] ?? r[10]).replace(/,/g, ''))) return true;
    const w = /(\b(save|saves|saving)\s+(you\s+)?(an?\s+(extra\s+)?|another\s+|up\s+to\s+)?|\b(discount|credit|rebate|savings?)\s+of\s+(an?\s+(extra\s+)?)?)(\$\s?(\d[\d,]*(\.\d+)?)\s*(-|–|—|to)\s*|(\d+(\.\d+)?)\s?%\s*(-|–|—|to)\s*)?$/i.exec(s.slice(Math.max(0, at - 50), at));
    if (!w) return false;
    if (w[9] == null) return true;
    const n = /\$\s?(\d[\d,]*(\.\d+)?)|(\d+(\.\d+)?)\s?%/y; n.lastIndex = at; const b = n.exec(s);
    if (!b) return false;
    const low = Number((w[10] ?? w[13]).replace(/,/g, '')), high = Number((b[1] ?? b[3]).replace(/,/g, ''));
    return (w[13] != null) === (b[3] != null) && low < high && !OWN_ASK.test(s.slice(at + b[0].length));
  };
  for (const sentence of text.split(/[!?;\n]+|\.(?!\d)/)) {
    // A range: two sums of one kind with only a dash between them, the smaller first, the second with no time to pay of
    // its own and not named the total (PAY_LATE, TOTAL): "$300–$500", "Deposit $100 - $300", "10% — 20%", not "Total
    // $1,500 — $300 due at signing" (Codex Part 6 review 35) nor "Deposit $100 — $1,400 due upon delivery" (Codex Part 6
    // review 36); words of the job's start keep it (START: Codex Part 6 review 38). Each sum written is kept
    // as [where it starts, where it ends, a percent, its number] (a comma right after it is not its own: "Deposit $100 –
    // $300, due at signing").
    const amts: [number, number, boolean, number][] = []; const amt = /\$\s?((\d{1,3}(,\d{3})+|\d+)(\.\d+)?)|(\d+(\.\d+)?)\s?%/g;
    for (let m = amt.exec(sentence); m; m = amt.exec(sentence)) amts.push([m.index, m.index + m[0].length, m[1] == null, Number((m[1] ?? m[5]).replace(/,/g, ''))]);
    // (also after a comma: "Deposit $100 — $1,400, due upon delivery"; other words of paying later in the second sum's own
    // words, up to the next comma, "and", "but", "then" or sum, make two payments too, unless they qualify the range:
    // "Deposit $100 - $300 depending on final material costs"; words that ask money before the work there keep the range:
    // "Deposit $100 – $300, due at signing")
    // (`split`: the second sum of such a pair that is a payment of its own; a heading or a list does not take it:
    // "Deposit: $100 — $1,400 due upon delivery", "Deposit: $100 — $1,400 total" (Codex Part 6 review 38))
    const ranges: [number, number][] = []; const split: number[] = [];
    for (let i = 1; i < amts.length; i++) {
      const a = amts[i - 1], b = amts[i]; const after = sentence.slice(b[1]).replace(/^\s*,/, '');
      if (!/^\s*[-–—]+\s*$/.test(sentence.slice(a[1], b[0]))) continue;
      const words = after.split(/,|\b(and|but|then)\b|\$\s?\d|\d\s?%/i)[0];
      const apart = (PAY_LATE.test(after) || TOTAL.test(after) || (LATER.test(words) && !/^\s*(\(|depending|depends|based|subject|according|dependent|vary|varies|varying|plus|for\b)/i.test(after)))
        && !ADVANCE.test(words) && !START.test(words);
      if (apart) split.push(b[0]); else if (a[2] === b[2] && a[3] < b[3]) ranges.push([a[0], b[0]]);
    }
    // (a comma inside a number, "$1,800", does not cut; a dash between words does: "$0 due today — $300 at signing"
    // (Codex Part 6 review 34), not the dash of a range)
    const cuts = [0]; const cut = /,(?!\d)|\bbut\b|\bhowever\b|\bthough\b|\band\b|\bthen\b|\s[-–—]+\s|—/gi;
    for (let c = cut.exec(sentence); c; c = cut.exec(sentence)) {
      const at = c.index;
      if (!(/[-–—]/.test(c[0]) && ranges.some(([s, t]) => s < at && at < t))) cuts.push(at + c[0].length);
    }
    // two sums with only a dash between them that are not a range are two payments: that dash cuts even with no spaces
    // around it ("Deposit $100–$1,400 due upon delivery") (Codex Part 6 review 37)
    for (let i = 1; i < amts.length; i++) {
      const a = amts[i - 1], b = amts[i];
      if (/^\s*[-–—]+\s*$/.test(sentence.slice(a[1], b[0])) && !ranges.some(([s]) => s === a[0]) && !cuts.some((k) => k > a[1] && k <= b[0])) cuts.push(b[0]);
    }
    cuts.sort((x, y) => x - y);
    const partText = (k: number) => sentence.slice(cuts[k], k + 1 < cuts.length ? cuts[k + 1] : sentence.length);
    const partAt = (at: number) => { let k = 0; while (k + 1 < cuts.length && cuts[k + 1] <= at) k++; return k; };
    const partEnd = (k: number) => (k + 1 < cuts.length ? cuts[k + 1] : sentence.length);
    // 2: the part asks money before the work; 1: it names none but may carry the sum; 0: its sums do not count
    // (read on to the end of the sentence, so that "pay $900 today" sees ", after the work is done" after it; a match
    // still has to start in the part)
    // (where each match of those words that asks money starts and ends, in the sentence: the list rule below)
    const advs: [number, number][] = [];
    const asks = cuts.map((_, k) => {
      const part = partText(k); const rest = sentence.slice(cuts[k]); const each = new RegExp(ADVANCE.source, 'gi'); let named = false; let yes = false;
      // (when: the matches that name the payment only by the time of signing, booking or scheduling)
      const mine: [number, number][] = []; let when = true;
      for (let m = each.exec(rest); m && m.index < part.length; m = each.exec(rest)) {
        named = true;
        // (a sum written as money saved right before it: saved() above)
        if (!NEG.test(part.slice(Math.max(0, m.index - 40), m.index)) && !NOTHING.test(rest.slice(Math.max(0, m.index - 40), m.index + m[0].length))
          && !NOT_ASKED.test(rest.slice(m.index + m[0].length))
          && !(/^[$\d]/.test(m[0]) && saved(part, m.index))) {
          yes = true; mine.push([cuts[k] + m.index, cuts[k] + m.index + m[0].length]);
          if (!WHEN_ONLY.test(m[0])) when = false;
        }
      }
      // a part whose sums are all money saved and that names the payment only by its time asks nothing: "Get $300 off at
      // time of booking", "Save $50 at signing" (Codex Part 6 review 47), unless its own words speak of paying: "Save $50 with
      // full payment at signing" asks the whole price, "Save $50 if you pay at booking" asks money, not "with no payment
      // today" nor paying later: "... when you pay in full after the job", "... if you pay on completion" (Codex Part 6
      // review 48); any time to pay after it other than signing, booking, scheduling or the start, past "in full", "due" or
      // the way to pay, is a later one: "... with full payment due when we finish the job", "... if you pay by check upon
      // completion"; "a payment plan" asks nothing then (Codex Part 6 review 49)
      if (yes && when) { const n = /\$\s?\d[\d,]*(\.\d+)?|\d+(\.\d+)?\s?%/g; let any = false; let all = true;
        for (let x = n.exec(part); x; x = n.exec(part)) { any = true; if (!saved(part, x.index)) all = false; }
        const pays = /\b(pay|pays|paying|paid|payments?(?!\s+plans?\b)|pre-?pa(y|ys|id|ying|yments?))\b/gi; let pay = false;
        for (let p = pays.exec(part); p; p = pays.exec(part)) {
          let then = part.slice(p.index + p[0].length);
          for (let i = 0; i < 3; i++) then = then.replace(/^\s+(in\s+full|(the\s+)?(rest|balance|remainder|full\s+(amount|price))|it(\s+all)?|us|everything|((is|will\s+be)\s+)?(due|payable)|(by|with|via|in|using)\s+(cash|check|cheque|(credit\s+|debit\s+)?card|zelle|venmo|paypal|wire(\s+transfer)?|bank\s+transfer))\b/i, '');
          const late = /^\s*,?\s*(when|once|after|upon|on|at|by|as\s+soon\s+as|following|within|later|until|till|net\s+\d+|in\s+(\d+|two|three|four|several|equal|monthly)\s+(installments?|instalments?|payments?)|in\s+(installments?|instalments?)|monthly|weekly|over\s+(time|\d+))\b/i.test(then)
            && !/^\s*,?\s*((at|on|upon)\s+((the\s+)?time\s+of\s+)?((contract\s+)?signing|booking|scheduling)\b|(when|once|as\s+soon\s+as)\s+(you\s+|we\s+)?(sign|book|schedul)|at\s+(the\s+)?(start|beginning)\b)/i.test(then);
          if (!NEG.test(part.slice(Math.max(0, p.index - 40), p.index)) && !NOTHING.test(part.slice(Math.max(0, p.index - 40), p.index + p[0].length))
            && !NOT_ASKED.test(part.slice(p.index + p[0].length)) && !PAY_LATE.test(then) && !late) pay = true;
        }
        if (any && all && !pay) yes = false; }
      if (yes) advs.push(...mine);
      return yes ? 2 : named || LATER.test(part) ? 0 : 1;
    });
    // A sentence that names no money before the work goes on from the one just before it when its first sum comes right
    // after "another", "plus"... ("Deposit $80. Another $80 for the parts."), unless its words speak of paying later.
    const first = /\d{1,3}(\.\d+)?\s?%|\$\s?\d/.exec(sentence);
    // A sentence that opens with money before the work and a colon ("Up front: $80 for parts and $80 for labor"): the
    // heading covers each sum listed after it with "and" or "then" whose own words name no time to pay.
    const colon = sentence.indexOf(':');
    const head = colon >= 0 && !!first && colon < first.index && cuts.length > 0 && partAt(colon) === 0 && asks[0] === 2
      && (new RegExp(ADVANCE.source, 'i').test(sentence.slice(cuts[0], colon)) || /^\s*(in\s+)?advance\s*$/i.test(sentence.slice(cuts[0], colon)));
    const goesOn = !asks.includes(2) && near && carry > 0 && !!first && asks[partAt(first.index)] === 1
      && /(\b(another|additional|plus|extra)\s+(of\s+)?|\+\s*)$/i.test(sentence.slice(cuts[partAt(first.index)], first.index));
    if (!asks.includes(2) && !goesOn) { if (first) near = false; continue; }
    found = true;
    // each sum in the sentence, as [where it starts, where it ends, cents], in the order written
    const nums: [number, number, number][] = [];
    const pct = /(\d{1,3}(\.\d+)?)\s?%/g, sum = /\$\s?(\d[\d,]*(\.\d{1,2})?)/g;
    for (let p = pct.exec(sentence); p; p = pct.exec(sentence)) if (!saved(sentence, p.index)) nums.push([p.index, p.index + p[0].length, Math.round(total * Number(p[1]))]);
    for (let d = sum.exec(sentence); d; d = sum.exec(sentence)) if (!saved(sentence, d.index)) nums.push([d.index, d.index + d[0].length, Math.round(Number(d[1].replace(/,/g, '')) * 100)]);
    nums.sort((a, b) => a[0] - b[0]);
    // a range is one sum, its upper end: "Deposit $100 - $300 depending on final material costs" asks up to $300 (the
    // words before the range name the deposit; "final" there is about the price) (Codex Part 6 review 36)
    for (let i = nums.length - 1; i > 0; i--) if (ranges.some(([s, t]) => nums[i - 1][0] === s && nums[i][0] === t)) nums.splice(i - 1, 2, [nums[i - 1][0], nums[i][1], nums[i][2]]);
    // A part that names money before the work with its own sum ("Deposit $80 and labor is $920", "$500 for the heater
    // and $80 deposit"): the sums of the parts that name no such money are the price of the work, not asked before it,
    // unless the sentence lists them under that ask: a heading with a colon (above), or sums each "for" something, with
    // the ask opening the list or closing it in the same part ("Deposit of $80 for parts and $80 for labor", "$80 for
    // materials and $80 for labor up front") (Codex Part 6 review 9).
    const own = nums.some((k) => asks[partAt(k[0])] === 2);
    // (where each match of those words starts and ends, advs above: "pay ... in advance" and "$80 for labor in advance"
    // run over a sum; the words open the list when they end by the first sum, and close it when they end after the last
    // one: "We need $80 for materials and $80 for labor in advance", not "Pay $80 for parts in advance and $80 for labor"
    // (Codex Part 6 review 20); words that say the opposite neither open nor close it: "A booking fee is not required,
    // but we need a deposit of $80 for parts and $80 for labor" (Codex Part 6 review 22))
    // (a sum before the list or after it in a part about paying later is not one of the list: "... and $80 for labor
    // in advance and the remaining $840 on completion" (Codex Part 6 review 21))
    let lo = 0, hi = nums.length;
    while (lo < hi && asks[partAt(nums[lo][0])] === 0) lo++;
    while (hi > lo && asks[partAt(nums[hi - 1][0])] === 0) hi--;
    const ln = nums.slice(lo, hi);
    const n0 = ln.length ? ln[0] : null, n1 = ln.length ? ln[ln.length - 1] : null;
    const a0 = advs.length ? advs[0] : null, a1 = advs.length ? advs[advs.length - 1] : null;
    const list = ln.length > 1 && !!n0 && !!n1 && ln.every((k) => /^\s*for\b/i.test(sentence.slice(k[1])))
      && ((!!a0 && a0[0] < n0[0] && a0[1] <= n0[1] && partAt(a0[0]) === partAt(n0[0]) && asks[partAt(n0[0])] === 2)
        || (!!a1 && a1[1] > n1[1] && partAt(a1[1] - 1) === partAt(n1[0]) && asks[partAt(n1[0])] === 2));
    // A sum joined by "another", "plus"... to a sum of a part that names money before the work, before it or after it,
    // is asked too ("Deposit $80 and another $80 for materials", "$80 for parts and another $80 up front"), unless the
    // words from the other sum to the next one speak of paying later ("Deposit $80 and the rest, another $920, when
    // done") (Codex Part 6 review 10).
    const gap = (a: number, b: number) => sentence.slice(a < 0 ? 0 : nums[a][1], b < nums.length ? nums[b][0] : sentence.length);
    // The words after a sum, up to the next one: the parts after its own stay with it while they only say when ("...,
    // when done"); a part with a sum of its own or that names the balance itself ("..., balance due on completion",
    // "..., balance $840 on completion") is another payment and is not read with it (Codex Part 6 review 11).
    const tail = (i: number) => {
      const stop = i + 1 < nums.length ? nums[i + 1][0] : sentence.length;
      let k = partAt(nums[i][0]); let to = Math.min(partEnd(k), stop);
      while (to < stop && k + 1 < cuts.length) {
        k++;
        if (/\$\s?\d|\d\s?%/.test(partText(k)) || BALANCE.test(partText(k))) break;
        to = Math.min(partEnd(k), stop);
      }
      return sentence.slice(nums[i][1], to);
    };
    const joined = (i: number) => (i > 0 && asks[partAt(nums[i - 1][0])] === 2 && MORE.test(gap(i - 1, i)) && !LATER.test(gap(i - 1, i) + tail(i)))
      || (i + 1 < nums.length && asks[partAt(nums[i + 1][0])] === 2 && MORE.test(gap(i, i + 1)) && !LATER.test(gap(i - 1, i) + gap(i, i + 1)));
    // each sum in a part that counts
    const all = nums.filter((k, i) => asks[partAt(k[0])] === 2 || (asks[partAt(k[0])] === 1 && !split.includes(k[0]) && (!own || head || list || joined(i))));
    // a sum whose own words (up to the sums next to it in its part, or up to the word joining them) speak of paying
    // later and not before the work: "$920 balance on completion"
    const marks = all.filter((k, i) => {
      const part = partAt(k[0]);
      let before = sentence.slice(i && partAt(all[i - 1][0]) === part ? all[i - 1][1] : cuts[part], k[0]);
      let after = sentence.slice(k[1], i + 1 < all.length && partAt(all[i + 1][0]) === part ? all[i + 1][0] : partEnd(part));
      const joins = new RegExp(MORE.source, 'gi'); let from = 0;
      for (let j = joins.exec(before); j; j = joins.exec(before)) from = j.index + j[0].length;
      before = before.slice(from);
      const next = MORE.exec(after); if (next) after = after.slice(0, next.index);
      // (the words that name money before the work may run over the sum: "pay $300 in advance for the final fixtures")
      // (also a time to pay of its own right after the sum that LATER does not name: "Deposit: $100 and $1,400 due upon
      // delivery", "... then $1,400 net 30" (Codex Part 6 review 38); also after a comma, read on as tail() does: "Deposit:
      // $100 and $1,400, payable upon delivery", "... then $1,400, net 30" (Codex Part 6 review 39))
      const own = PAY_LATE.test(after) || PAY_LATE.test(tail(nums.indexOf(k)));
      return !((LATER.test(before) || LATER.test(after) || own) && !ADVANCE.test(before + sentence.slice(k[0], k[1]) + after));
    });
    const cents: number[] = []; let run = 0;
    marks.forEach((k, i) => {
      // two payments each named as money before the work (or listed under such a heading), in parts joined by "and" or
      // "then" ("$80 due today and $80 at signing"), are both asked: added up (joined by a comma, the second often names
      // the same deposit again)
      const between = i ? sentence.slice(marks[i - 1][1], k[0]) : '';
      const pa = i ? partAt(marks[i - 1][0]) : 0, pb = partAt(k[0]);
      const counted = (part: number) => asks[part] === 2 || ((head || list) && asks[part] === 1);
      const both = !!i && pa !== pb && counted(pa) && counted(pb) && /\b(and|then)\b/i.test(between);
      if (i && (MORE.test(between) || both)) run += k[2];
      else {
        if (i) cents.push(run);
        // the first sum of a sentence brought in by "another", "plus"...: added to the last sum asked before it
        run = (!i && carry && MORE.test(sentence.slice(cuts[partAt(k[0])], k[0])) ? carry : 0) + k[2];
      }
    });
    if (marks.length) {
      cents.push(run); carry = run;
      // the next sentence may go on from this one only when no other sum (one it left out: "balance $920 on
      // completion") is written after the last one counted
      let last = -1; const any = /\d{1,3}(\.\d+)?\s?%|\$\s?\d/g;
      for (let m = any.exec(sentence); m; m = any.exec(sentence)) last = m.index;
      near = last < marks[marks.length - 1][1];
    }
    // "Payment in full before work starts": the whole total
    if (!cents.length && asks.some((a, k) => a && /(full|entire|whole)/i.test(partText(k)))) cents.push(Math.round(total * 100));
    if (cents.length) most = Math.max(most ?? 0, Math.max(...cents) / 100);
  }
  return found ? { amount: most } : null;
}
/** Pro writes a quote right in the chat: lines (labor, materials, trip, urgency, discount), what is included, how long it is valid. */
/** `job`: the open job the pro came from (the button on its order page). */
export default function QuoteForm({ conv, me, recent = [], services, jobs, job, licensed = true, checking = false, openQuotes = [] }: { conv: string; me: string; recent?: Recent[]; services: Opt[]; jobs: Job[]; job?: string; licensed?: boolean; /** the pro's license number is still being checked */ checking?: boolean; openQuotes?: OpenQuote[] }) {
  const t = useT(); const lang = useLang();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>(FRESH);
  const vals = lines.map((l) => parseMoney(l.amt));
  const total = Math.round(lines.reduce((n, l, i) => n + (Number.isNaN(vals[i]) ? 0 : signed(l, vals[i])), 0) * 100) / 100;
  const badAmt = vals.map((v) => Number.isNaN(v) || v > 500000);
  const noName = lines.map((l, i) => !badAmt[i] && vals[i] > 0 && !l.label.trim());
  const [title, setTitle] = useState('');
  const [ex, setEx] = useState<Extra>(NONE);
  const foot = useRef<HTMLDivElement>(null); const [stopped, setStopped] = useState(false); // (its answer to "Send quote": new quotes of this pro do not go out)
  const [swap, setSwap] = useState(''); // the quote chosen while the form kept the pro's own lines (pickReplace; kept in the draft)
  // what the last chosen quote wrote into the form, kept in the draft: switching compares with it even when that quote has
  // left the chat's open quotes meanwhile (declined, answered, replaced: Codex Part 6 review 30)
  const [base, setBase] = useState<Fill | null>(null);
  const today = pacificToday();
  const x = (k: keyof Extra) => ({ value: ex[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEx({ ...ex, [k]: e.target.value }) });
  // A half-written quote is kept in this browser (per chat and per account) and comes back after leaving the chat or a
  // reload, until it is sent (navigation review: unsaved quotes were lost when the pro went to check a price). It is written
  // on every change. While a quote is on its way the draft carries `sending`: if the page was left or reloaded before the
  // answer, the next visit drops the draft when that quote is in the chat.
  const key = `nf_quote_${me}_${conv}`; const loaded = useRef(false);
  // Two tabs share one draft. This page remembers the draft as it last read or wrote it (`mine`) and removes it only while
  // it is still that one or still carries this page's own send: a draft another tab changed meanwhile stays (Codex Part 6
  // review 30). `flying`: this page's own send on its way.
  const mine = useRef<string | null>(null); const flying = useRef<string | null>(null);
  const keepDraft = (d: QDraft) => { const v = JSON.stringify(d); unsent.setItem(key, v); mine.current = v; };
  const dropDraft = (sendId?: string) => {
    const cur = unsent.getItem(key); const d = cur ? (JSON.parse(cur) as QDraft | null) : null;
    if (cur != null && (cur === mine.current || (sendId != null && d?.sending?.id === sendId))) unsent.removeItem(key);
    mine.current = null;
  };
  const recentNow = useRef(recent); recentNow.current = recent;
  // The quote of a send is in the chat: the quote made with that send's key (Codex Part 6 review 33); for a mark from
  // before keys, a quote of that title that was not there before the send (a new version keeps its title, Codex Part 6
  // review 27) and is not older than 5 minutes before it.
  const arrivedFor = (s: Sending, list: Recent[]) => (s.id != null ? list.some((q) => q.key === s.id)
    : list.some((q) => q.title.trim() === s.title.trim() && Date.parse(q.at) >= s.at - 300000 && !(s.before ?? []).includes(q.id)));
  // (the choice "a new version or another job" is not part of it: the same quote sent again goes with its first send's key
  // whichever the pro chose, and the database gives back the quote of the send that arrived first, never a second one:
  // Codex Part 6 review 38)
  // It is read as the server reads it (sendQuote): "1,200" and "$1,200" are one sum, and a line with neither words nor a sum is none. The
  // same quote written in two ways in two tabs is one quote as well.
  const plain = (x?: string) => String(x ?? '').replace(/\r\n?/g, '\n').trim();
  const sumOf = (x?: string) => { const n = parseMoney(x ?? ''); return Number.isNaN(n) ? plain(x) : n; };
  const formIs = (d: QDraft) => JSON.stringify([plain(d.title), (d.lines ?? []).map((l) => [l.kind, plain(l.label), sumOf(l.amt)]).filter(([, label, sum]) => label || sum),
    Object.fromEntries(Object.entries({ ...NONE, ...d.ex, replace: '' }).map(([k, v]) => [k, plain(v)]))]);
  // this page's last send that did not come back as sent, with the form it sent (Codex Part 6 review 32)
  const lastSend = useRef<{ s: Sending; form: string } | null>(null);
  // A send still on its way when the page was reloaded can arrive after this page was drawn. For 2 minutes after the
  // send, and until the pro changes or closes the draft, the draft goes as soon as the chat (it refreshes every few
  // seconds) shows that quote, so the same quote is not sent twice (Codex Part 6 review 28). `seen`: the draft's values
  // are in the form (the first save after a reload runs before they are).
  const pending = useRef<{ s: Sending; snap: string; seen: boolean } | null>(null);
  // The sends of the last 2 minutes in this chat, shared by the pro's tabs and kept apart from the draft: each send's key
  // and the fingerprint of the form it sent. A change in any tab, a page reloaded or a draft closed does not take one off:
  // the same form sent again goes with that key while the first send may still be on its way, and the database gives back
  // the one quote (Codex Part 6 reviews 37 and 38). Its key is not used again once its quote is in the chat (a send after
  // that is a new quote, as decided in review 31); it goes 2 minutes after the last send with its key (each tab sees the
  // quote come in on its own refresh, so the first to see it does not take it off). A tab whose chat has not shown the quote
  // yet (it refreshes every few seconds, more slowly in the background) sends this same form with its key, also after the
  // first send's answer came back in another tab: the database then gives back that quote (Codex Part 6 review 39). It keeps
  // no text of the quote, its old sends go from the browser as it is read, and it goes with the drafts at sign-out. It keeps
  // every send of those 2 minutes: a list cut to its last few could lose a first send's key to sends of other forms that
  // failed meanwhile (Codex Part 6 review 40).
  const sentKey = `nf_qsent_${me}_${conv}`;
  const writeSent = (list: Sent[]) => { try { if (list.length) unsent.setItem(sentKey, JSON.stringify(list)); else unsent.removeItem(sentKey); } catch { /* storage off */ } };
  const readSent = (): Sent[] => {
    try {
      const raw = unsent.getItem(sentKey); if (raw == null) return [];
      const v = JSON.parse(raw) as Sent[];
      const list = Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && typeof x.form === 'string' && typeof x.at === 'number'
        && typeof x.last === 'number' && Date.now() - x.last < 120000) : [];
      if (!Array.isArray(v) || list.length !== v.length) writeSent(list);
      return list;
    } catch { return []; }
  };
  // the keys of the quotes this page has seen in the chat: a quote that comes in is one not seen before
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    seen.current = new Set(recentNow.current.map((q) => q.key ?? '').filter(Boolean));
    try {
      const raw = unsent.getItem(key); mine.current = raw;
      let d = JSON.parse(raw || 'null') as QDraft | null; let s: Sending | undefined = d?.sending;
      if (d && s) {
        if (arrivedFor(s, recentNow.current)) { unsent.removeItem(key); mine.current = null; d = null; }
        else if (!(Date.now() - (s.last ?? s.at) < 120000)) { delete d.sending; s = undefined; keepDraft(d); }
      }
      if (d) {
        // drafts from before kept the amount as a number
        const T = d.title ?? '', E = { ...NONE, ...d.ex }, W = typeof d.swap === 'string' ? d.swap : '';
        const L = Array.isArray(d.lines) && d.lines.length ? d.lines.slice(0, 20).map((l) => ({ kind: (l.kind && l.kind in LINE_KINDS ? l.kind : 'other') as Line['kind'], label: String(l.label ?? ''), amt: l.amt ?? (l.amount ? String(l.amount) : '') })) : FRESH;
        const B = d.base && typeof d.base.title === 'string' && Array.isArray(d.base.lines) ? { ...d.base, lines: d.base.lines.map((l) => ({ kind: l.kind, label: String(l.label ?? ''), amt: String(l.amt ?? '') })) } : null;
        setTitle(T); setLines(L); setEx(E); setSwap(W); setBase(B); setOpen(true);
        if (s) pending.current = { s, snap: JSON.stringify([T, L, E, W]), seen: false };
      }
    } catch { /* no draft */ }
    loaded.current = true;
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    const empty = !title.trim() && lines.every((l) => !l.label.trim() && !l.amt.trim()) && Object.values(ex).every((v) => !v);
    // a restored draft the pro changed or closed is theirs again: it stays, whatever shows up in the chat
    const p = pending.current; let keep = true;
    if (p) {
      const now = JSON.stringify([title, lines, ex, swap]);
      if (!p.seen) p.seen = open && now === p.snap;
      else if (!open || now !== p.snap) { pending.current = null; keep = false; }
    }
    try {
      if (!open || empty) dropDraft();
      else {
        // the mark of a send goes on only for this page's own send on its way (or the restored one it still waits for)
        let was: QDraft | null = null; try { was = JSON.parse(unsent.getItem(key) || 'null') as QDraft | null; } catch { /* storage off: said when the words are written down below */ }
        // (also when the form is back to just what a send of the last 2 minutes from any tab sent (the shared list) and its
        // quote is not in the chat yet: the draft is that send's again, so it goes when the quote comes in or when the pro
        // comes back to the chat, also after this tab was closed (Codex Part 6 review 39))
        const fp = print(formIs({ title, lines, ex }));
        const back = readSent().filter((x) => x.form === fp && !recentNow.current.some((q) => q.key === x.id))
          .reduce<Sent | undefined>((a, b) => (!a || b.last > a.last ? b : a), undefined);
        const sending = pending.current?.s ?? (keep && was?.sending?.id != null && was.sending.id === flying.current ? was.sending : undefined)
          ?? (back ? { title, at: back.at, id: back.id, last: back.last } : undefined);
        keepDraft({ title, lines, ex, ...(swap ? { swap } : {}), ...(base ? { base } : {}), ...(sending ? { sending } : {}) });
      }
    } catch { /* storage full or off */ }
  }, [key, open, title, lines, ex, swap, base]);
  useEffect(() => {
    // This page's own send whose answer did not come back (a network error after the quote was made): when the chat
    // (it refreshes every few seconds) shows the quote made with its key and the form is still as it was sent, the quote
    // went out: the form closes as after a restored send. Otherwise the chat's new open quote would ask "a new version or
    // another job?", and "Another job" would send the same quote a second time (Codex Part 6 review 33).
    // The same goes for a send of this same form from any tab (the shared list): the form closes when that send's quote comes
    // into the chat, also after a change undone, or open since before the send (Codex Part 6 review 38). Only as it comes in:
    // the same quote written again after that is the pro's own (another job).
    const now = formIs({ title, lines, ex });
    const fresh = recent.filter((q) => q.key && !seen.current.has(q.key)).map((q) => q.key as string);
    for (const k of fresh) seen.current.add(k);
    const came = open && !flying.current && fresh.length ? readSent().find((x) => x.form === print(now) && fresh.includes(x.id)) : undefined;
    if (came) { lastSend.current = null; pending.current = null; try { dropDraft(came.id); } catch { /* storage off */ } sent(); setOpen(false); return; }
    const ls = lastSend.current;
    if (ls && !flying.current && recent.some((q) => q.key === ls.s.id)) {
      // (its quote is in the chat: a send after that is a new quote, also when the form was changed meanwhile)
      lastSend.current = null;
      if (now === ls.form) { pending.current = null; try { dropDraft(ls.s.id); } catch { /* storage off */ } sent(); setOpen(false); return; }
    }
    const p = pending.current; if (!p?.seen) return;
    if (arrivedFor(p.s, recent)) { pending.current = null; try { dropDraft(p.s.id); } catch { /* storage off */ } sent(); setOpen(false); }
    else if (!(Date.now() - (p.s.last ?? p.s.at) < 120000)) {
      // the shared draft's mark of this send counts from its last send, which another tab may have made since (the same
      // form sent again there with the same key): while that is under 2 minutes ago this page keeps waiting with it, and
      // only a mark that is really old is removed (Codex Part 6 review 34)
      let d: QDraft | null = null; try { d = JSON.parse(unsent.getItem(key) || 'null') as QDraft | null; } catch { /* storage off */ }
      const shared = d?.sending && d.sending.id != null && d.sending.id === p.s.id ? d.sending : undefined;
      if (shared && Date.now() - (shared.last ?? shared.at) < 120000) p.s = shared;
      else {
        pending.current = null;
        try { if (d && shared && shared.at === p.s.at) { delete d.sending; keepDraft(d); } } catch { /* storage off */ }
      }
    }
  }, [recent, key]);
  const forget = () => { try { dropDraft(); } catch { /* storage off */ } };
  const [went, setWent] = useState<string[]>([]); // the jobs whose quotes have gone out from this page: nothing is missing for them now
  const sent = () => { forget(); setWent((w) => [...w, ex.booking || job || '']); setTitle(''); setLines(FRESH); setEx(NONE); setSwap(''); setBase(null); };
  // Sending: mark the draft, and forget it as soon as the server says the quote went out, even if the pro already left the
  // chat (this keeps running; the form's own success step would not run then). Each send has its own mark, and its key is
  // kept with the quote in the database. The same quote sent again while its first send may still be on its way goes with
  // that send's key, and the database gives back the quote it already made instead of a second one the client could accept
  // as well (Codex Part 6 review 31): a form restored unchanged with the mark of a send (a page reloaded, a second tab),
  // this same form again after the answer to its send was lost, or this same form sent in any tab within 2 minutes of that
  // send while its quote is not in the chat (review 38).
  const send = async (p: Parameters<typeof sendQuote>[0], f: FormData) => {
    let cur: string | null = null; let d: QDraft | null = null;
    try { cur = unsent.getItem(key); d = cur ? (JSON.parse(cur) as QDraft | null) : null; } catch { /* storage off */ }
    // (a send whose quote is already in the chat is over: this same form sent now is a new quote)
    const live = (x?: Sending) => (x?.id != null && !recentNow.current.some((q) => q.key === x.id) && Date.now() - (x.last ?? x.at) < 120000 ? x : undefined);
    const form = formIs({ title, lines, ex }); const same = d != null && formIs(d) === form;
    // the key of: the send this restored form carries; this page's own last send of this same form; a send of this same
    // form another tab has marked in the shared draft; a send of this same form in the shared list of recent sends (each for
    // 2 minutes after the last send with it); otherwise a new one. Of those, the one sent last: another tab may have sent
    // this same form again since (Codex Part 6 reviews 36-38).
    const listed = readSent().filter((x) => x.form === print(form)).map((x): Sending => ({ title: String(f.get('title') ?? ''), at: x.at, id: x.id, last: x.last }));
    const again = [pending.current?.seen ? live(pending.current.s) : undefined,
      lastSend.current?.form === form ? live(lastSend.current.s) : undefined, same ? live(d?.sending) : undefined, ...listed.map(live)]
      .reduce<Sending | undefined>((a, b) => (b && (!a || (b.last ?? b.at) > (a.last ?? a.at)) ? b : a), undefined);
    const s: Sending = again ? { ...again, last: Date.now() }
      : { title: String(f.get('title') ?? ''), at: Date.now(), before: recentNow.current.map((q) => q.id), id: newKey() };
    const pd = pending.current; if (again && pd && pd.s.id === again.id) pd.s = s;
    const id = s.id!; f.set('key', id); flying.current = id; lastSend.current = { s, form };
    writeSent([...readSent().filter((x) => x.id !== id), { id, form: print(form), at: s.at, last: s.last ?? s.at }]);
    // The mark goes on the draft only while the draft is the one this page last read or wrote (or holds this same quote): a
    // newer draft another tab wrote meanwhile stays as it is, and the answer to this send does not remove it (Codex Part 6
    // reviews 30 and 31).
    if (cur == null || cur === mine.current || same) try { keepDraft({ title, lines, ex, ...(swap ? { swap } : {}), ...(base ? { base } : {}), sending: s }); } catch { /* storage off */ }
    // (no answer: nobody knows whether it went out, and the form says so (LOST). Signed out by now: the sign-in opens, the draft stays)
    const r = await careful(sendQuote)(p, f).finally(() => { if (flying.current === id) flying.current = null; });
    // (an ok answer: this page shows "Quote sent." in the form, so its quote coming into the chat does not close the form,
    // also when it sent a restored draft with the mark of a send still on its way: that wait is over (Codex Part 6 review 40))
    if (r?.ok) { lastSend.current = null; if (pending.current?.s.id === id) pending.current = null; seen.current.add(id); try { dropDraft(id); } catch { /* storage off */ } }
    // Any other answer keeps the key, here and in the draft's mark (until the form changes, for 2 minutes after the send):
    // the quote may have been made all the same (an answer lost on the way back, or between the site and the database),
    // and sending this same form again then gets that quote back instead of a second one (Codex Part 6 review 32).
    // NovaFides stopped this page: said beside the button with the way to the reason, not by the form's own line.
    const no = r?.error === PAGE_STOPPED; setStopped(no);
    // (the writing box of the chat lies over the foot of the form, and the answer comes up there)
    if (r?.error) for (const ms of [150, 700]) setTimeout(() => intoSight([...(foot.current?.closest('form')?.querySelectorAll('[role=alert]') ?? [])].pop()), ms);
    return no ? undefined : r;
  };
  // Choosing a service from my price list writes the job name and my price into the quote; both stay editable.
  const fromPrice = (id: string) => { const sv = services.find((x) => x.id === id); if (!sv) return;
    if (!title.trim()) setTitle(sv.name ?? sv.label);
    if (sv.price != null && !lines[0]?.label && !lines[0]?.amt) setLines(lines.map((l, k) => (k === 0 ? { ...l, kind: 'labor', label: sv.name ?? sv.label, amt: sv.unit == null ? String(sv.price) : '' } : l))); };
  // A quote for an open job begins with the quote it takes the place of (a pro who typed only the extra work cut the agreed
  // price: M4). Without one: the job's name and the number the client already read in the order (the pro's own price, raised to
  // their smallest job or taken from their photo), not the price of the list; a price per hour or per piece is not the sum of a
  // job and stays out. The service, the permit answer and the day stay empty: the database keeps the job's own. How long it
  // takes: a quote that still waits says it itself, or a new version of a six-hour quote went out with the two hours of the
  // visit; once the client accepted it, the visit says it (it took the quote's length then, and the pro or the office may have
  // changed it since).
  const fillJob = (j: Job): Fill => {
    const name = j.name || services.find((x) => x.id === j.svc)?.name || '';
    const from = j.now ? fillOf(j.now) : { title: name, includes: '', notes: '', lines: FRESH.map((l, k) => (k === 0 && j.price != null && name ? { ...l, label: name, amt: j.unit == null ? String(j.price) : '' } : l)) };
    const hrs = j.now?.status === 'sent' ? j.now.hours ?? j.hours : j.hours ?? j.now?.hours;
    return { ...from, service: '', permit: '', duration: j.now?.duration || '', hrs: hrs ? String(hrs) : '', valid_until: '' };
  };
  const begin = (j: Job) => { const n = fillJob(j); setTitle(n.title); setLines(n.lines); setSwap(''); setBase(n);
    setEx({ ...NONE, booking: j.id, includes: n.includes, notes: n.notes, duration: n.duration, hrs: n.hrs }); };
  // "New version of" a quote: an empty form starts from that quote's lines, so the pro only changes what changed. It keeps
  // the service and the permit answer too (the database keeps them as well: a new version is the same job), and how long
  // the job takes and the "valid until" day, unless that day has passed (Codex Part 6 review 28).
  const fillOf = (o: OpenQuote): Fill => ({ title: o.title, lines: o.lines.slice(0, 20).map((l) => ({ kind: l.kind, label: l.label, amt: String(l.amount) })),
    includes: o.includes || '', notes: o.notes || '', service: o.service && services.some((s) => s.id === o.service) ? o.service : '',
    permit: o.permit === true ? 'yes' : o.permit === false ? 'no' : '', duration: o.duration || '', hrs: o.hours ? String(o.hours) : '',
    valid_until: o.validUntil && o.validUntil >= today ? o.validUntil : '' });
  // The form holds these lines exactly as choosing their quote wrote them in.
  const linesAre = (ls: Line[]) => lines.length === ls.length
    && lines.every((l, i) => l.kind === ls[i].kind && l.label === ls[i].label && l.amt === ls[i].amt);
  // Switching from one quote to another: what the first one wrote into the form and the pro has not changed gives way to
  // the second one's, or the first quote's lines, terms, service and permit answer would go out as a new version of the
  // second (Codex Part 6 reviews 25 and 29). Each part on its own: lines the pro typed or changed stay, with an offer to
  // start from the chosen quote instead, while the title and the boxes the pro left as the first quote wrote them follow.
  // `was`: what the choice before wrote in; `to`: the choice itself; `offer`: the pro's own lines get the offer.
  const take = (n: Fill, was: Fill | null, to: Partial<Extra>, offer: string) => {
    const f = base ?? was;
    const takeLines = lines.every((l) => !l.label.trim() && !l.amt.trim()) || (f != null && linesAre(f.lines));
    // a box (and the title) is the pro's unless it still says what the quote before wrote in: one the pro emptied stays
    // empty (Codex Part 6 review 26); on the first choice an empty one takes the quote's
    const mine = <K extends 'title' | 'includes' | 'notes' | 'valid_until'>(k: K, now: string) => (f ? (now === f[k] ? n[k] : now) : now.trim() ? now : n[k]);
    // the service, the permit answer and the length: an empty one means "none chosen" and takes the quote's (the database
    // fills the first two from the quote being replaced as well)
    const job = (k: 'service' | 'permit' | 'hrs') => (ex[k] && !(f && ex[k] === f[k]) ? ex[k] : n[k]);
    setSwap(!takeLines && !linesAre(n.lines) ? offer : '');
    setTitle(mine('title', title)); if (takeLines) setLines(n.lines);
    setEx({ ...ex, ...to, service: job('service'), permit: job('permit'), hrs: job('hrs'), includes: mine('includes', ex.includes), notes: mine('notes', ex.notes),
      duration: n.duration, valid_until: mine('valid_until', ex.valid_until) });
    setBase(n);
  };
  const pickReplace = (v: string) => {
    const q = openQuotes.find((o) => o.id === v); const was = openQuotes.find((o) => o.id === ex.replace);
    if (q) take(fillOf(q), was ? fillOf(was) : null, { replace: v }, v); else { setSwap(''); setEx({ ...ex, replace: v }); }
  };
  // The same for "Change for" a job: lines the pro typed stay, with the offer to start from what was agreed.
  const pickJob = (v: string) => {
    const j = jobs.find((o) => o.id === v);
    if (j) take(fillJob(j), null, { booking: v }, j.now ? v : ''); else { setSwap(''); setEx({ ...ex, booking: v }); }
  };
  // "Start from B": all of B, its empty boxes too (another job's terms would go out with B's lines: Codex Part 6 reviews
  // 27 and 28)
  const startFrom = (n: Fill) => { setTitle(n.title); setLines(n.lines); setSwap(''); setBase(n);
    setEx({ ...ex, includes: n.includes, notes: n.notes, service: n.service, permit: n.permit, duration: n.duration, hrs: n.hrs, valid_until: n.valid_until }); };
  const forJob = jobs.find((j) => j.id === ex.booking);
  // The pro's own price per hour or per piece, said beside the lines: of the job this quote is for (until a quote says its
  // lines), else of the service chosen from the list.
  const mineOf: Opt | undefined = forJob ? (forJob.now || forJob.agreed ? undefined : forJob) : services.find((x) => x.id === ex.service);
  const each = mineOf?.unit != null && mineOf.price != null ? mineOf : null;
  const swapTo = !swap ? undefined : ex.booking ? (swap === ex.booking && forJob?.now ? fillJob(forJob) : undefined)
    : ((q) => q && fillOf(q))(swap === ex.replace ? openQuotes.find((o) => o.id === swap) : undefined);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  // a removed line can be put back for 8 seconds (an empty one is simply gone)
  const undo = useUndo<Line>();
  const blankLine = (l: Line) => !l.label.trim() && !l.amt.trim();
  const dropLine = (i: number) => {
    const line = lines[i];
    setLines(lines.length > 1 ? lines.filter((_, k) => k !== i) : FRESH.slice(0, 1));
    if (blankLine(line)) undo.clear(); else undo.keep(line, i);
  };
  const undoBar = undo.gone && <UndoBar text={t('Line removed: {what}', { what: undo.gone.item.label.trim() || t(LINE_KINDS[undo.gone.item.kind]) })} onUndo={() => putBackLine()} full={lines.length >= 20} />;
  const putBackLine = () => {
    if (lines.length >= 20) return;
    const g = undo.take(); if (!g) return;
    setLines((cur) => { const next = cur.length === 1 && blankLine(cur[0]) ? [] : [...cur]; if (next.length >= 20) return cur; next.splice(Math.min(g.at, next.length), 0, g.item); return next; });
  };
  // The job or the quote this one was meant for can be gone by now (the job finished, cancelled or given to another
  // technician; the quote answered by the client): the chat refreshes, the choice would silently drop out of the form and
  // the quote would go out as a new job the client can accept. Sending waits until the pro chooses again.
  const lostJob = Boolean(ex.booking) && !jobs.some((j) => j.id === ex.booking);
  // The license that counts for this quote, as the database checks it: a change quote for a job, the license that covers
  // that job (its company's, or the pro's own: my_job_licensed); a new job, the pro's own or current company's license
  // for this trade (pro_works_licensed). A pro who moved teams quotes the old team's job under the old team's license.
  const lic = ex.booking ? (jobs.find((j) => j.id === ex.booking)?.licensed ?? licensed) : licensed;
  const lostQuote = !ex.booking && Boolean(ex.replace) && ex.replace !== 'separate' && !openQuotes.some((o) => o.id === ex.replace);
  const choose = !ex.booking && (openQuotes.length > 0 || lostQuote);
  const pastDay = Boolean(ex.valid_until) && ex.valid_until < today;
  const why = badAmt.some(Boolean) ? 'Fix the amount: type it like 12.50.' : noName.some(Boolean) ? 'Describe every line that has a price.'
    : pastDay ? 'The “valid until” date has passed. Pick today or a later day.' : '';
  // Without a license and without a service that says it, the pro answers whether the job needs a city building permit
  // (California B&P 7048: no permit work without a license). "Yes" cannot be sent; "Not sure" gets a hint.
  const askPermit = !lic && !ex.service && !ex.booking;
  const permitWhy = askPermit && !ex.permit ? 'Answer the question: does this job need a city building permit?' : '';
  // A quote of $0 is a forgotten price, never a free job (M1). What is still to be written is said quietly, and at the button
  // only once something is typed: right after "Quote sent." the empty form asks for nothing (M22).
  const sumWhy = badAmt.some(Boolean) || total > 0 ? '' : total < 0 ? 'The discount is bigger than the total.'
    : vals.some((v) => v > 0) ? 'This quote comes to $0. Write what the job costs.' : 'Add at least one line with a price.';
  const started = Boolean(title.trim() || ex.includes.trim() || ex.notes.trim()) || lines.some((l) => l.label.trim() || l.amt.trim());
  const todo = started ? permitWhy || sumWhy : '';
  // The price agreed for the job this quote changes: the new total takes the place of all of it.
  const agreed = forJob?.agreed ? forJob.price ?? forJob.now?.total ?? null : null;
  // Same check as the database (0078): nothing offered for a review, no limits on reviews.
  const deal = reviewDeal([title, ex.includes, ex.notes, ...lines.map((l) => l.label)].join('\n'));
  // Without a license: the bill with the sales tax has to stay under $1,000 as well (materials at the highest rates of the
  // state, about 11%), and one bigger job may not be split into small quotes (a hint: only the pro knows that it is one job).
  const materials = lines.reduce((n, l, i) => n + (l.kind === 'material' && vals[i] > 0 ? vals[i] : 0), 0);
  const taxOver = !lic && total < 1000 && materials > 0 && total + materials * 0.115 >= 1000;
  const others = lic || (choose && !ex.replace) ? 0 : openQuotes.reduce((n, o) => n + ((ex.booking || o.id !== ex.replace) && !(o.validUntil && o.validUntil < today) ? o.total : 0), 0)
    + jobs.reduce((n, j) => n + (j.agreed && j.id !== ex.booking ? j.price ?? 0 : 0), 0);
  const split = others > 0 && total > 0 && total < 1000 && Math.round((others + total) * 100) >= 100000;
  // At most $1,000 or 10% of the price, whichever is less, in whole cents rounded down ($99.99 for a $999.99 job).
  const cap = Math.min(100000, Math.floor(Math.round(total * 100) / 10)) / 100;
  const charges = lines.filter((l, i) => vals[i] > 0 && (l.kind === 'trip' || TRIPISH.test(l.label))).length;
  const oneCharge = lic && total > 0 && total <= 750 && charges > 1;
  // Money before the work, in the words or as lines of their own ("Deposit" $150 twice: $300 is asked; added in cents).
  const said = lic && total > 0 ? advanceAsk([title, ex.includes, ex.notes].join('\n'), total) : null;
  // A deposit line counts with its amount, or with the sum its words name when that is bigger ("Deposit 30%" for $100).
  const lineCents = lic && total > 0 ? lines.reduce<number | null>((m, l, i) => {
    const v = Number.isNaN(vals[i]) ? 0 : vals[i]; const a = l.kind !== 'discount' ? advanceAsk(l.label, total) : null;
    return a && (v > 0 || a.amount) ? (m ?? 0) + Math.max(Math.round(v * 100), Math.round((a.amount ?? 0) * 100)) : m;
  }, null) : null;
  const lineAsk = lineCents == null ? null : lineCents / 100;
  const adv = said || lineAsk != null ? { amount: said && said.amount == null && lineAsk == null ? null : Math.max(said?.amount ?? 0, lineAsk ?? 0) } : null;
  const blocked = Boolean(why) || Boolean(sumWhy) || Boolean(permitWhy) || Boolean(deal) || (askPermit && ex.permit === 'yes') || (!lic && total >= 1000) || lostJob || lostQuote;
  // Finish typing a line without accidentally sending the quote on Enter.
  const typeLine = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault();
  };
  // Opened from an order, the quote is for that job from the start, with its name and the pro's own price in it: as a new
  // job it would leave the client's order saying that the price comes in the quote.
  const start = () => { const from = jobs.find((j) => j.id === job); if (from) begin(from); setOpen(true); };
  if (!open) return <button type="button" className="btn ghost sm" onClick={start}>🧾 {t('Send a quote')}</button>;
  // A half-written quote comes back with the job it was begun for. The pro who came from another order is told so, or its price
  // would go to the first one.
  const came = jobs.find((j) => j.id === job && j.id !== ex.booking && !went.includes(j.id));
  const due = came || ex.booking || lostJob ? undefined : jobs.find((j) => !j.agreed && !j.now && !went.includes(j.id)); // (one whose quote waits for the client's answer needs no other)
  return (
    <ActionForm action={send} className="card formcard quoteform" okText onOk={sent}>
      <input type="hidden" name="conv" value={conv} />
      <b>🧾 {t('Quote')}</b>
      <label className="f sm">{t('Job')} <input className="inp" name="title" onKeyDown={typeLine} required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('E.g. faucet repair')} /></label>
      <div className="chips">
        <select className="inp" name="service" value={ex.service} style={{ width: 'auto', maxWidth: '100%' }} aria-label={t('Service')} onChange={(e) => { setEx({ ...ex, service: e.target.value }); fromPrice(e.target.value); }}><option value="">{t('Service (optional)')}</option>{services.map((s) => <option key={s.id} value={s.id}>{s.label}{s.price != null ? ` · ${usdShort(s.price)}${s.unit ? ` ${t(s.unit)}` : ''}` : ''}</option>)}</select>
        {(jobs.length > 0 || lostJob) && <select className="inp" name="booking" value={ex.booking} onChange={(e) => pickJob(e.target.value)} style={{ width: 'auto', maxWidth: '100%' }} aria-label={t('For an existing job')} aria-invalid={lostJob || undefined}><option value="">{t('New job')}</option>{jobs.map((j) => <option key={j.id} value={j.id}>{t(j.agreed ? 'Change for' : 'Price for')}: {j.label}</option>)}{lostJob && <option value={ex.booking} disabled>{t('A job no longer open for you')}</option>}</select>}
      </div>
      {lostJob && <div className="err" role="alert">{t('The job you chose this change for is no longer open for you: it was finished, cancelled or given to another technician. Choose again: a change for another job, or a new job.')}</div>}
      {came && <div className="note sm" role="status" style={{ margin: 0 }}>{t('You came from the order “{job}”, but this quote is not for it.', { job: came.label })} <button type="button" className="linkbtn" onClick={() => begin(came)}>{t('Start a new one for that order')}</button> <span className="mu xs">{t('What is written here will be cleared.')}</span></div>}
      {due && <span className="xs swapq">{t('No agreed price yet: {job}.', { job: due.label.replace(/\.$/, '') })} <button type="button" className="linkbtn xs" onClick={() => pickJob(due.id)}>{t('This quote is for that job')}</button></span>}
      {choose && <label className="f sm">{t(lostQuote ? 'The quote you chose to replace is no longer open: the client may have just answered it. Choose again: is this one…' : openQuotes.length === 1 ? 'You have an open quote in this chat. Is this one…' : 'You have open quotes in this chat. Is this one…')}
        <select className="inp" name="replace" required value={ex.replace} onChange={(e) => pickReplace(e.target.value)}>
          <option value="" disabled>{t('Choose')}</option>
          {openQuotes.map((o) => <option key={o.id} value={o.id}>{t('A new version of “{title}” ({total})', { title: o.title, total: usd(o.total) })}</option>)}
          {lostQuote && <option value={ex.replace} disabled>{t('A quote no longer open')}</option>}
          <option value="separate">{t(openQuotes.length === 0 ? 'A quote for another job' : openQuotes.length === 1 ? 'Another job: the open quote stays open' : 'Another job: the open quotes stay open')}</option>
        </select>
        <span className="mu xs">{t('A new version replaces the old one: the client can accept only the new one.')}</span></label>}
      {swapTo && <span className="xs swapq">{t('Your lines stay as you wrote them.')} <button type="button" className="linkbtn xs" onClick={() => startFrom(swapTo)}>{t('Start from “{title}” instead', { title: swapTo.title })}</button></span>}
      {each && <span className="mu xs qunit">{t('Your price')}: {each.unit ? '' : `${t('from')} `}{usdShort(each.price!)}{each.unit ? ` ${t(each.unit)}` : ''}</span>}
      {lines.map((l, i) => (
        <Fragment key={i}>
        {/* "Line removed ↶ Undo" stands where the line was */}
        {undo.gone?.at === i && undoBar}
        <div className="lnrow">
          <div className="qline">
            <select className="inp" name="kind" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as Line['kind'] })} aria-label={t('Type')}>{Object.entries(LINE_KINDS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
            <input className="inp" name="label" onKeyDown={typeLine} value={l.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={80} placeholder={t('Description')} aria-label={t('Description')} aria-invalid={noName[i] || undefined} />
            {/* read whole, never cut: the first 12 characters of a pasted "$1,250.50   $200" are a sum too (Codex Part 6 review 17) */}
            <input className="inp" name="amount" onKeyDown={typeLine} inputMode="decimal" autoComplete="off" value={l.amt} onChange={(e) => set(i, { amt: e.target.value })} placeholder="$" aria-label={t('Amount, $')} aria-invalid={badAmt[i] || undefined} />
            <button type="button" className="linkbtn xs" onClick={() => dropLine(i)} aria-label={t('Remove line {n}', { n: i + 1 })}>✕</button>
          </div>
          {badAmt[i] && <span className="err xs" role="alert">{t('Type the amount like 12.50.')}</span>}
          {noName[i] && <span className="err xs" role="alert">{t('Describe this line: the client needs to see what the price is for.')}</span>}
        </div></Fragment>))}
      {undo.gone && undo.gone.at >= lines.length && undoBar}
      <div className="chips" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button type="button" className="btn ghost sm" onClick={() => setLines([...lines, { kind: 'other', label: '', amt: '' }])} disabled={lines.length >= 20}>+ {t('Add line')}</button>
        <b className="num" style={{ fontSize: 26 }}>{t('Total')}: {usd(total)}</b>
      </div>
      {sumWhy && <span className={total < 0 ? 'err xs' : 'mu xs'}>{t(sumWhy)}</span>}
      {agreed != null && <div className="note sm" role="status" style={{ margin: 0 }}>{t('Agreed now: {sum}. The new total takes the place of the whole price, so write all of the work here, not only what was added.', { sum: usd(agreed) })}
        {total > 0 && total < agreed && <b> {t('Your total is lower than the agreed price.')}</b>}</div>}
      {materials > 0 && <span className="mu xs">{t('The client reads this as the price before sales tax. Tax on materials, if you charge it, has its own field on the bill.')}</span>}
      {taxOver && <div className="note law xs">⚖ {t('With sales tax on the materials the bill can reach $1,000. Without a CSLB license the bill has to stay under $1,000 with the tax too.')}</div>}
      {forJob?.fee ? <span className="mu xs">{t('The client saw a visit fee of {fee} when asking. It is part of this price, not on top of it: count it in.', { fee: usdShort(forJob.fee) })}</span> : null}
      {forJob?.urgent ? <span className="mu xs">{t('The client saw {fee} for an urgent visit when asking. It is part of this price, not on top of it: count it in.', { fee: `+${usdShort(forJob.urgent)}` })}</span> : null}
      <textarea className="inp" name="includes" {...x('includes')} maxLength={1000} placeholder={t('What is included (e.g. parts, cleanup, 1-year warranty on labor)')} />
      <textarea className="inp" name="notes" {...x('notes')} maxLength={1000} placeholder={t('What may need a separate agreement (e.g. if the valve body is damaged)')} />
      <label className="f sm">{t('About how long the job takes')}
        <select className="inp" name="hrs" {...x('hrs')}>
          <option value="">{ex.booking ? t('Not said: as it is now') : t('Not said ({length})', { length: lengthWords(null, lang) })}</option>
          {lengthChoices(Number(ex.hrs) || null).map((h) => <option key={h} value={h}>{lengthWords(h, lang)}</option>)}
        </select>
        <span className="mu xs">{t('The calendar keeps this time. Count the road too.')}{ex.duration && !ex.hrs && <> {t('Written before: “{words}”.', { words: ex.duration })}</>}</span></label>
      <label className="sm mu">{t('Valid until (optional)')} <input className="inp" type="date" name="valid_until" min={today} {...x('valid_until')} style={{ width: 'auto', padding: '6px 8px' }} aria-invalid={pastDay || undefined} />
        {ex.valid_until && !pastDay && <span className="xs"> {t('The client can accept it until {d}.', { d: dayWords(ex.valid_until, lang) })}</span>}</label>
      {askPermit && <fieldset className="f sm permitq" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend>{t('Does this job need a city building permit?')}</legend>
        <div className="chips">{([['no', 'No'], ['yes', 'Yes'], ['unsure', 'Not sure']] as const).map(([v, l]) => (
          <label key={v} className="chip"><input type="radio" name="permit" value={v} required checked={ex.permit === v} onChange={() => setEx({ ...ex, permit: v })} /> {t(l)}</label>))}</div>
      </fieldset>}
      {askPermit && ex.permit === 'yes' && <div className="err" role="alert">🔒 {t('A job that needs a building permit needs a CSLB license. Pass it to a licensed colleague: “Cannot take it?” above.')}</div>}
      {askPermit && ex.permit === 'unsure' && <div className="note xs">{t('Check with the city building department before you start. If the job needs a permit, it needs a licensed pro.')}</div>}
      {deal && <div className="err" role="alert">{t(DEAL_WHY[deal])}</div>}
      {oneCharge && <div className="note law xs">⚖ {t('On a job of $750 or less you may charge only one service charge, including any trip charge or inspection fee (California B&P 7159.14). Put them in one line.')}</div>}
      {adv && total <= 750 && <div className="note law xs">⚖ {t('On a job of $750 or less, payment should not be due before the work is completed (California B&P 7159.10). Asking for money earlier needs a full written home improvement contract, and the down payment may be at most {cap} (B&P 7159.5).', { cap: usd(cap) })}</div>}
      {adv && total > 750 && (adv.amount == null || adv.amount > cap + 0.004) && <div className="note law xs">⚖ {t('The down payment may not exceed $1,000 or 10% of the price, whichever is less: {cap} for this quote (California B&P 7159.5). Later payments may not run ahead of the work done.', { cap: usd(cap) })}</div>}
      {split && <div className="note law xs">⚖ {t('With your other quotes to this client this makes {sum}. If all of it is one job, it needs a CSLB license: a bigger job cannot be split into small ones.', { sum: usd(others + total) })}</div>}
      {!lic && total >= 1000 && <div className="err" role="alert">🔒 {t(checking ? 'Your license number is still being checked. Until then you can only quote jobs under $1,000 in total (labor and materials).' : 'Without a CSLB license you can only quote jobs under $1,000 in total (labor and materials). Lower the total or add your license in “Edit profile”.')}</div>}
      {total > 500 && <div className="canote">⚖ {CA_PRO_NOTE[lang] ?? CA_PRO_NOTE.en}</div>}
      <Disclaimer style={{ margin: 0 }} />
      {(why || todo) && <span className={why ? 'err xs' : 'mu xs'} role="status">{t(why || todo)}</span>}
      <div className="chips" ref={foot}><button className="btn sm" disabled={blocked}>{t('Send quote')}</button><button type="button" className="btn ghost sm" onClick={() => { sent(); setOpen(false); }}>{t('Cancel')}</button></div>
      {stopped && <div className="err sm" role="alert">{t(PAGE_STOPPED)} <Link className="tap" href="/account/profile">{t('My profile')} →</Link></div>}
    </ActionForm>
  );
}
