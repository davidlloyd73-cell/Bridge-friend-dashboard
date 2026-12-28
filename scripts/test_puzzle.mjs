// Tests for bridge-puzzle.js. Run from the repo root:  node scripts/test_puzzle.mjs
// Part 1 checks the rules against the flip chart's own examples and hand-built
// cases. Part 2 generates thousands of problems and checks they're well formed.
import {
  makeHand, sqot, responseToSuit, responseTo1NT, overcall, responseToOvercall,
  responseTo1NTOvercall, ntLead, makeProblem, legalBids, parseCard, TYPES,
  openingBidFor, openerAfter1NT, losers, openerAfterRaise, responderSecondBid, openerAfterTransferCont,
  respondTakeout, vs1NT, overOvercall, respond2C, respond2NT, respondPreempt, suitLead,
  weakTwoReply, afterIntervention, signalCard, doubledScore,
  twoSuitOpening, responderSuitTip, longSuitOver1NT, lightOvercall, openerRebid, suitTricks,
} from "../bridge-puzzle.js";

let fails = 0, passes = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passes++ : fails++;
  if (!ok) console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

// "AQ732 9652 64 K852" = spades hearts diamonds clubs, "-" for a void.
const R = { A: 14, K: 13, Q: 12, J: 11, T: 10 };
function H(str) {
  const parts = str.split(" ");
  const cards = [];
  parts.forEach((p, i) => {
    const s = 3 - i;
    if (p === "-") return;
    p.replace(/10/g, "T").split("").forEach((ch) => cards.push({ s, r: R[ch] || Number(ch) }));
  });
  if (cards.length !== 13) throw new Error(`${str} has ${cards.length} cards`);
  return makeHand(cards);
}
const C = 0, D = 1, Hh = 2, S = 3;

// ---- Card 9: SQOT examples -------------------------------------------------
eq("SQOT AQ732 = 7", sqot(H("AQ732 K52 64 852"), S), 7);
eq("SQOT K8632 = 6", sqot(H("K8632 K52 64 852"), S), 6);
eq("SQOT A108632 = 8", sqot(H("A108632 K52 64 85"), S), 8);
// Over 1♥: AQ732 with 6+ pts overcalls 1♠; K8632 doesn't.
eq("overcall AQ732 1S", overcall(H("AQ732 852 K64 52"), Hh)?.answer, "1S");
eq("overcall K8632 pass", overcall(H("K8632 852 Q64 52"), Hh)?.answer, "P");
// Over 1♠ (needs the two level): A108632 SQOT 8 → 2♥ wouldn't apply; use hearts.
eq("overcall A108632 at 2 level", overcall(H("52 A108632 K64 Q5"), S)?.answer, "2H");

// ---- Card 10: the four (1♥)-1♠-(2♣)-? examples ----------------------------
const ov = (hand) => responseToOvercall(H(hand), Hh, "1S", "2C")?.answer;
eq("card10 Q52 → 2S", ov("Q52 9652 64 K852"), "2S");
eq("card10 J842 → 3S", ov("J842 5 A7532 974"), "3S");
eq("card10 98532 → 4S", ov("98532 97432 4 A2"), "4S");
eq("card10 no fit → 2D", ov("5 753 AQ1095 K632"), "2D");

// ---- Card 3: support line -----------------------------------------------------
eq("1H, 4 hearts 7pts → 2H", responseToSuit(H("Q42 K863 J52 964"), Hh)?.answer, "2H");
eq("1H, 4 hearts 11pts → 3H", responseToSuit(H("A42 K863 Q52 J64"), Hh)?.answer, "3H");
eq("1S, singleton adds 3 → 4S (10+3)", responseToSuit(H("KJ63 5 A9752 Q64"), S)?.answer, "4S");
eq("1S, 4 spades 4 pts → pass", responseToSuit(H("Q963 J52 8642 75"), S)?.answer, "P");

// ---- Card 4: without support, Rule of 14 -------------------------------
eq("1H, 4 spades → 1S", responseToSuit(H("KJ63 52 Q752 964"), Hh)?.answer, "1S");
eq("1S, 5 diamonds 9 pts → 2D (9+5=14)", responseToSuit(H("52 K63 KQ752 J64"), S)?.answer, "2D");
eq("1S, 8+5=13 but 14 with length pts → rejected", responseToSuit(H("52 K63 KJ752 J64"), S), null);
eq("over 1S, A108632 with 7 pts → pass (8+ needed)", overcall(H("52 A108632 K64 85"), S)?.answer, "P");
eq("1S, 5 diamonds 7pts, 3 spades honour → 2S", responseToSuit(H("Q52 863 KJ752 64"), S)?.answer, "2S");
eq("1H, 4 clubs + 4 spades, weak → 1S (cheapest)", responseToSuit(H("Q752 64 J83 K952"), Hh)?.answer, "1S");
eq("1S, 7pts, no 1-level, 2 spades → 1NT", responseToSuit(H("52 K632 Q75 J964"), S)?.answer, "1N");
eq("1D, 4 hearts 4 spades → 1H (cheapest of fours)", responseToSuit(H("K752 Q864 J3 952"), D)?.answer, "1H");

// ---- Card 6: responding to 1NT ------------------------------------------------
eq("1NT, 5 hearts weak → 2D transfer", responseTo1NT(H("52 Q8642 J73 952"))?.answer, "2D");
eq("1NT, 11 balanced no major → 2NT", responseTo1NT(H("K52 Q86 A732 Q52"))?.answer, "2N");
eq("1NT, 14 with five spades → 2H transfer", responseTo1NT(H("AQ863 K6 K73 Q52"))?.answer, "2H");
eq("1NT, 16 with six hearts → 2D transfer", responseTo1NT(H("52 AQ8632 K73 KJ"))?.answer, "2D");
eq("1NT, 14 no 4-card major → 3NT", responseTo1NT(H("K52 Q86 AK73 J52"))?.answer, "3N");
eq("1NT, weak with 5 clubs rejected (Stayman)", responseTo1NT(H("52 864 J73 Q9852")), null);
eq("1NT, 11 with 4 spades rejected (Stayman)", responseTo1NT(H("K952 Q86 A73 Q52")), null);

// ---- Card 8: 1NT overcall and responses --------------------------------
eq("over 1D, 16 bal with AJ5 → 1NT", overcall(H("KQ5 A963 AJ5 J52"), D)?.answer, "1N");
eq("over 1D, 13 with K5 doubleton, SOS → X", overcall(H("KQ53 A963 K5 J52"), D)?.answer, "X");
eq("over 1D, 16 bal with K5 doubleton rejected", overcall(H("KQ53 A963 K5 AJ2"), D), null);
eq("partner 1NT ovc, 5 pts 5 hearts → 2H", responseTo1NTOvercall(H("52 QJ862 J73 952"), C)?.answer, "2H");
eq("partner 1NT ovc, 8 bal → 2NT", responseTo1NTOvercall(H("K52 Q86 J732 Q52"), C)?.answer, "2N");

// ---- Opening leads vs NT ----------------------------------------------------
eq("lead from KQJ73 → K", ntLead([13, 12, 11, 7, 3])?.r, 13);
eq("lead from K9752 → 5", ntLead([13, 9, 7, 5, 2])?.r, 5);
eq("lead from QJ1062 → Q", ntLead([12, 11, 10, 6, 2])?.r, 12);
eq("lead from KQ852 rejected", ntLead([13, 12, 8, 5, 2]), null);
eq("lead from KJ1052 rejected", ntLead([13, 11, 10, 5, 2]), null);


// ---- Cards 1, 2, 7: opening --------------------------------------------------
const op = (hand) => openingBidFor(H(hand))?.answer;
eq("16 bal 4♠4♥ → 1H", op("AQ52 KJ63 K4 Q52"), "1H");
eq("16 bal 4♠4♦ → 1S", op("AQ52 K63 KJ63 Q5"), "1S");
eq("13 bal 5♠332 → 1NT", op("AQ852 K63 J4 Q52"), "1N");
eq("12 bal 4432 → 1NT", op("A852 K63 K4 Q852"), "1N");
eq("25 unbalanced with ♣ → 2C", op("A4 A5 AK3 AKQJ85"), "2C");
eq("18 bal → 1 longest (♦)", op("AQ5 KJ6 AJ963 Q5"), "1D");
eq("21 bal → 2NT", op("AQ5 KJ6 AJ93 KQ5"), "2N");
eq("24 bal → 2C", op("AKQ5 KJ6 AJ9 KQ5"), "2C");
eq("Rule of 20 = 19 → pass (9+6+4)", op("K98632 A754 Q4 5"), "P");
eq("Rule of 20 = 20 → 1S (10+6+4)", op("K98632 A754 K4 5"), "1S");
eq("Rule of 20 5-5 → higher ranking 1H", op("4 AJ852 32 KQ963"), "1H");
eq("21 unbalanced → rejected (card 18 not photographed)", op("A4 AKQJ85 AK3 75"), undefined);
eq("21 unbalanced ♣ longest rejected", op("84 A5 AK3 AKQJ85"), undefined);
eq("24 unbalanced → 2C", op("A4 AKQJ85 AKQ 75"), "2C");
eq("good 7-card suit, 8 pts → 3S", op("KQJ9852 5 Q4 852"), "3S");

// ---- Card 5: opener after 1NT ----------------------------------------------
const nt = (hand, resp) => openerAfter1NT(H(hand), resp)?.answer;
eq("1NT-2NT with 12 → pass", nt("A852 K63 K4 Q852", "2N"), "P");
eq("1NT-2NT with 14 → 3NT", nt("A852 K63 Q4 KQ85", "2N"), "3N");
eq("1NT-2NT with 13 rejected", nt("A852 K63 Q4 KJ85", "2N"), undefined);
eq("1NT-2D transfer → 2H", nt("A82 K63 Q42 KJ85", "2D"), "2H");
eq("1NT-2D, 13 with four hearts rejected", nt("A8 K632 Q42 KJ85", "2D"), undefined);
eq("1NT-2H transfer, 13 with 3 spades → 2S", nt("A82 K63 Q42 KJ85", "2H"), "2S");
eq("1NT-2D, max 14 with four hearts → 3H", nt("A8 K632 Q42 KJ85".replace("Q42","K42"), "2D"), "3H");
eq("1NT-2S → 3C", nt("A82 K63 Q42 KJ85", "2S"), "3C");


// ---- Second batch of cards ----------------------------------------------
// Card 22/23: weak twos and threes (the chart's own examples)
eq("KJ9842 → 2S", op("KJ9842 52 Q4 852"), "2S");
eq("A109732 → 2H", op("52 A109732 Q4 852"), "2H");
eq("K76432 diamonds → pass", op("52 Q4 K76432 852"), "P");
eq("AJ7432 clubs → pass", op("52 Q4 852 AJ7432"), "P");
eq("QJ107432 → 3H", op("5 QJ107432 Q4 852"), "3H");
eq("A976432 rejected (chart: 2♦ only if...)", op("5 52 A976432 852"), undefined);
eq("KQJ97432 eight → 4C", op("52 52 2 KQJ97432"), "4C");
eq("2H-? 74 J104 KJ96 A742 → 3H", respondPreempt(H("74 J104 KJ96 A742"), 2, 2)?.answer, "3H");
eq("2H-? A4 J4 AK63 A7432 (16) → 2NT ask (p9)", respondPreempt(H("A4 J4 AK63 A7432"), 2, 2)?.answer, "2N");
eq("... and card 22's 4H also accepted", respondPreempt(H("A4 J4 AK63 A7432"), 2, 2)?.answers, ["2N", "4H"]);
eq("3H-? 73 J74 A9632 Q42 → 4H", respondPreempt(H("73 J74 A9632 Q42"), 2, 3)?.answer, "4H");
eq("3H-? KQ74 93 KQJ2 QJ9 → pass", respondPreempt(H("KQ74 93 KQJ2 QJ9"), 2, 3)?.answer, "P");
// Conventions p1: LTC
eq("LTC KJ84 Q6 Q9742 96 = 8", losers(H("KJ84 Q6 Q9742 96")), 8);
eq("LTC AQ632 K742 KJ6 3 = 6", losers(H("AQ632 K742 KJ6 3")), 6);
eq("LTC 1S-3S, 6 losers → 4S", openerAfterRaise(H("AQ632 K742 KJ6 3"), 3, "3S")?.answer, "4S");
eq("LTC 1S-2S, 7 losers → pass", openerAfterRaise(H("AQ632 K742 J76 3"), 3, "2S")?.answer, "P");
// Card 21 / Conventions p2: Stayman examples
eq("Stayman reply Q74 9862 KQ10 AJ9 → 2H", nt("Q74 9862 KQ10 AJ9", "2C"), "2H");
eq("Stayman reply both majors → 2H", nt("KJ63 A742 KJ Q86", "2C"), "2H");
eq("Stayman reply KQ75 62 J74 AK64 → 2S", nt("KQ75 62 J74 AK64", "2C"), "2S");
eq("6 AK74 J9652 KQ2 → 2C", responseTo1NT(H("6 AK74 J9652 KQ2"))?.answer, "2C");
eq("... then 2H → 4H", responderSecondBid(H("6 AK74 J9652 KQ2"), "2C", "2H")?.answer, "4H");
eq("AQ74 K63 Q1063 75 → 2C", responseTo1NT(H("AQ74 K63 Q1063 75"))?.answer, "2C");
eq("... then 2H → 2NT", responderSecondBid(H("AQ74 K63 Q1063 75"), "2C", "2H")?.answer, "2N");
eq("weak J632 Q9743 63 92 → 2C", responseTo1NT(H("J632 Q9743 63 92"))?.answer, "2C");
eq("... then 2S → pass", responderSecondBid(H("J632 Q9743 63 92"), "2C", "2S")?.answer, "P");
eq("... or 2D → 2H", responderSecondBid(H("J632 Q9743 63 92"), "2C", "2D")?.answer, "2H");
// Conventions p10: transfers example
eq("AQ742 863 K4 Q103 → 2H", responseTo1NT(H("AQ742 863 K4 Q103"))?.answer, "2H");
eq("... then 2S → 2NT", responderSecondBid(H("AQ742 863 K4 Q103"), "2H", "2S")?.answer, "2N");
eq("opener K86 74 AQ63 AJ42 after 2NT → 4S", openerAfterTransferCont(H("K86 74 AQ63 AJ42"), 3, "2N")?.answer, "4S");
eq("weak six clubs → 2S", responseTo1NT(H("52 862 J3 Q98652"))?.answer, "2S");
eq("5H 4S 12 pts → 2D then 2S", responderSecondBid(H("KJ52 AQ863 J3 52"), "2D", "2H")?.answer, "2S");
// Card 11: take-out double
eq("over 1H, 15 SOS → X", overcall(H("AJ52 3 KQ74 AJ32"), Hh)?.answer, "X");
eq("(1H) X (P), 5 pts 5 spades → 1S", respondTakeout(H("Q8652 52 K73 965"), Hh)?.answer, "1S");
eq("(1H) X (P), 10 pts 5 spades → 2S", respondTakeout(H("Q8652 52 KJ3 A65"), Hh)?.answer, "2S");
eq("(1H) X (P), 14 pts 5 spades → 4S", respondTakeout(H("KQ652 52 AJ3 A65"), Hh)?.answer, "4S");
// Card 12: penalty doubles
eq("(1NT), 17 → X", vs1NT(H("AQ52 K3 KQ74 A32"))?.answer, "X");
eq("1H (2D), KJ94 diamonds 10 pts → X", overOvercall(H("A2 52 KJ94 Q9852"), Hh, "2D")?.answer, "X");
// Cards 17, 19
eq("2C-?, 8 pts five hearts → 2H", respond2C(H("52 KQ852 J73 Q52"))?.answer, "2H");
eq("2C-?, 3 pts → 2D", respond2C(H("52 852 J73 Q9852"))?.answer, "2D");
eq("2C-?, 9 pts five diamonds → 3D", respond2C(H("52 K52 KJ873 Q52"))?.answer, "3D");
eq("2NT-?, 6 with 4 hearts → 3C", respond2NT(H("K52 Q862 J73 952"))?.answer, "3C");
eq("2NT-?, 6 with 5 hearts → 3D", respond2NT(H("K5 Q8652 J73 952"))?.answer, "3D");
eq("2NT-?, 6 no major → 3NT", respond2NT(H("K52 Q86 J73 9852"))?.answer, "3N");
// Card 24: leads
eq("lead v suit, AK → A", suitLead(H("AK73 52 9864 J52"), Hh)?.s, S);
eq("lead v suit, KQ → K", suitLead(H("9873 52 KQ64 J52"), Hh)?.r, 13);
eq("NT lead KJ74 → 4", ntLead([13, 11, 7, 4])?.r, 4);
eq("NT lead AQ963 → 6", ntLead([14, 12, 9, 6, 3])?.r, 6);


// ---- Third batch ------------------------------------------------------------
// Conventions p9: weak twos
eq("AQ10653 diamonds → 2D", op("52 Q4 AQ10653 852"), "2D");
eq("K109432 hearts → 2H", op("52 K109432 Q4 852"), "2H");
eq("A85432 spades → not a weak two", op("A85432 Q4 852 52"), "P");
eq("p9 example: 2H-2NT, 53 AJ10432 K43 64 → 3D", weakTwoReply(H("53 AJ10432 K43 64"), Hh)?.answer, "3D");
eq("p9 minimum: 8+... Q-high suit → 3H", weakTwoReply(H("53 QJ9432 Q43 64"), Hh)?.answer, "3H");
eq("p9 maximum with four spades → 3S", weakTwoReply(H("K653 AJ10432 4 64"), Hh)?.answer, "3S");
eq("p9 maximum with AK → 3NT", weakTwoReply(H("53 AK9432 J43 64"), Hh)?.answer, "3N");
eq("20 unbalanced, five-card suit → 1H (three weak twos)", op("A4 AKQJ8 AK32 75"), "1H");
eq("21 balanced 5332 → 2NT", op("A4 AKQJ8 AK3 753"), "2N");
// Conventions p20: the exercise 1D (P) 1S (2H)
eq("p20 A: planning 2D → pass", afterIntervention(H("42 Q42 AQJ742 A3"), D, S, Hh)?.answer, "P");
eq("p20 B: planning 1NT → pass", afterIntervention(H("Q2 Q42 AQ42 AJ73"), D, S, Hh)?.answer, "P");
eq("p20 C: planning 3D → 3D", afterIntervention(H("2 Q42 AKJ742 AQ3"), D, S, Hh)?.answer, "3D");
eq("p20 D: planning 2NT → 2NT", afterIntervention(H("J92 AQ4 QJ72 AK10"), D, S, Hh)?.answer, "2N");
// Card 26: signalling example (dummy 753, ♥A led, spades trumps)
eq("Q82 → 8 (encourage)", signalCard([12, 8, 2], true)?.r, 8);
eq("1062 → 2 (discourage)", signalCard([10, 6, 2], true)?.r, 2);
eq("94 with trumps → 9", signalCard([9, 4], true)?.r, 9);
// Card 13: scoring doubled contracts
eq("3 down doubled NV = 500", doubledScore("down", 3, false), 500);
eq("4 down doubled vul = 1100", doubledScore("down", 4, true), 1100);
eq("2 overtricks doubled vul = 400", doubledScore("over", 2, true), 400);

// ---- Robson's tips: 2♣ (balanced or unbalanced) and 3♣ (equal-length suits) --
// Tip 2♣'s exercise hands (i)–(iv) and its 1♣–1♥–1NT deal.
eq("2♣ (i) KJ62 97 Q42 AK52 balanced", H("KJ62 97 Q42 AK52").bal, true);
eq("2♣ (i) opens 1NT", op("KJ62 97 Q42 AK52"), "1N");
eq("2♣ (ii) A3 A9762 A74 K108 balanced", H("A3 A9762 A74 K108").bal, true);
eq("2♣ (ii) opens 1H", op("A3 A9762 A74 K108"), "1H");
eq("2♣ (ii) 1H-1S → 1NT", openerRebid(H("A3 A9762 A74 K108"), Hh, "1S")?.answer, "1N");
eq("2♣ (iii) J2 KJ843 K972 AK unbalanced", H("J2 KJ843 K972 AK").bal, false);
eq("2♣ (iii) 1H-1S → 2D", openerRebid(H("J2 KJ843 K972 AK"), Hh, "1S")?.answer, "2D");
eq("2♣ (iv) Q3 86 AQJ AQ5432 opens 1C", op("Q3 86 AQJ AQ5432"), "1C");
eq("2♣ (iv) 1C-1H → 2C", openerRebid(H("Q3 86 AQJ AQ5432"), C, "1H")?.answer, "2C");
eq("2♣ deal: K108 J72 K4 AKJ97, 1C-1H → 1NT", openerRebid(H("K108 J72 K4 AKJ97"), C, "1H")?.answer, "1N");
// Tip 3♣'s exercise hands (i)–(iv) and its 1♠–1NT–2♥ deal.
eq("3♣ (i) 32 J984 AQ2 AKJ2 → 1H", twoSuitOpening(H("32 J984 AQ2 AKJ2"))?.answer, "1H");
eq("3♣ (ii) KQ32 Q62 94 AQJ2 → 1NT (trap)", twoSuitOpening(H("KQ32 Q62 94 AQJ2"))?.answer, "1N");
eq("3♣ (iii) A982 QJ43 KQ2 K9 → 1H", twoSuitOpening(H("A982 QJ43 KQ2 K9"))?.answer, "1H");
eq("3♣ (iv) KJ973 AK874 42 7 → 1S", twoSuitOpening(H("KJ973 AK874 42 7"))?.answer, "1S");
eq("3♣ deal: KJ983 AK532 8 J7, 1S-1NT → 2H", openerRebid(H("KJ983 AK532 8 J7"), S, "1N")?.answer, "2H");
eq("3♣ text: 15 with 4-4 majors, 1H-2C → 2NT", openerRebid(H("AQ52 KJ63 K4 Q52"), Hh, "2C")?.answer, "2N");
eq("15 four clubs four spades → 1S", twoSuitOpening(H("AQ52 K63 K4 QJ52"))?.answer, "1S");
// Left alone because the tips don't settle them.
eq("reverse (1C-1S, four diamonds... five clubs four hearts) rejected", openerRebid(H("K2 AJ43 72 AQ843"), C, "1S"), null);
eq("four-card support for partner rejected", openerRebid(H("KJ62 A9762 A7 K8"), Hh, "1S"), null);
eq("balanced 17 rejected", openerRebid(H("A3 A9762 AK4 K108"), Hh, "1S"), null);

// ---- Robson's tips 4♣ to 9♣ ----------------------------------------------------
// Tip 4♣: responder bids a suit wherever possible (partner opened 1♥).
eq("4♣ 9732 J73 AQ2 876 over 1H → 1S", responderSuitTip(H("9732 J73 AQ2 876"), Hh)?.answer, "1S");
eq("4♣ that hand is on tip 4♣", responderSuitTip(H("9732 J73 AQ2 876"), Hh)?.card.slice(0, 6), "Tip 4♣");
eq("4♣ K82 Q43 AK42 J97 over 1H → 2D, not 3NT", responderSuitTip(H("K82 Q43 AK42 J97"), Hh)?.answer, "2D");
// The book's 1NT hand (8 74 AJ94 J97532) is left out: with six clubs the Rule
// of 14 passes or fails depending on length points. A five-card version is clear.
eq("4♣ 8 74 AJ94 J97532 over 1H: borderline Rule of 14, rejected", responderSuitTip(H("8 74 AJ94 J97532"), Hh), null);
eq("4♣ 82 74 AJ94 J9753 over 1H → 1NT (too weak for two level)", responderSuitTip(H("82 74 AJ94 J9753"), Hh)?.answer, "1N");
eq("4♣ 2H over 1S needs five: 3-4-3-3 8 count → 1NT", responseToSuit(H("Q32 KJ42 J32 Q32"), S)?.answer, "1N");
eq("4♣ 2H over 1S needs five: four hearts four clubs → 2C", responseToSuit(H("32 KJ42 A32 KJ32"), S)?.answer, "2C");
eq("4♣ five hearts over 1S → 2H", responseToSuit(H("32 KJ942 A32 K32"), S)?.answer, "2H");
// Tip 5♣: the cheaper of four-card suits; five-card suits from the top.
eq("5♣ A53 Q7 KJ42 J962 over 1H → 2C", responderSuitTip(H("A53 Q7 KJ42 J962"), Hh)?.answer, "2C");
eq("5♣ AK42 973 Q972 32 over 1C → 1D", responderSuitTip(H("AK42 973 Q972 32"), C)?.answer, "1D");
eq("5♣ KQ32 J762 J4 762 over 1C → 1H", responderSuitTip(H("KQ32 J762 J4 762"), C)?.answer, "1H");
eq("5♣ AJ862 AJ753 42 6 over 1C → 1S", responderSuitTip(H("AJ862 AJ753 42 6"), C)?.answer, "1S");
eq("5♣ those hands are on tip 5♣", responderSuitTip(H("AK42 973 Q972 32"), C)?.card.slice(0, 6), "Tip 5♣");
// Tip 6♣: bid the contract (3NT over 1NT with a long minor).
eq("6♣ Q2 J86 Q2 AKJ432 over 1NT → 3NT", longSuitOver1NT(H("Q2 J86 Q2 AKJ432"))?.answer, "3N");
eq("6♣ six hearts, game values: left to the transfer problems", longSuitOver1NT(H("3 KJ9742 KJ4 A62")), null);
// Tip 7♣: rescue 1NT. The book bids naturally; we transfer.
eq("7♣ K7 987632 J4 952 → transfer 2D", longSuitOver1NT(H("K7 987632 J4 952"))?.answer, "2D");
eq("7♣ J9742 7 982 K932 → transfer 2H", longSuitOver1NT(H("J9742 7 982 K932"))?.answer, "2H");
eq("7♣ weak five-card minor: not covered with transfers", longSuitOver1NT(H("982 Q43 97642 32")), null);
eq("7♣ J8 J4 QJ52 AKJ42 → 3NT", longSuitOver1NT(H("J8 J4 QJ52 AKJ42"))?.answer, "3N");
// Tip 8♣: light overcalls on a good suit.
eq("8♣ KQ852 with 7 points over 1C → 1S", lightOvercall(H("KQ852 32 J32 432"), C)?.answer, "1S");
eq("8♣ Q10975 with 7 points over 1C → 1S", lightOvercall(H("Q10975 K2 J32 432"), C)?.answer, "1S");
eq("8♣ poor suit 97532 with 9 points → pass", lightOvercall(H("97532 K2 KJ2 Q32"), C)?.answer, "P");
eq("8♣ opening points are the ordinary overcall problem", lightOvercall(H("KQ852 A2 KJ2 432"), C), null);
// Tip 9♣: extra tricks before top tricks.
for (let seed = 1; seed <= 300; seed++) {
  const p = makeProblem(seed, "extratricks");
  const e = [3, 2, 1, 0][p.options.indexOf(p.best)];
  // Put the first trick's two cards back to check the deal as it was made.
  p.hand.suits[p.played.suit].push(p.played.you); p.dummyHand.suits[p.played.suit].push(p.played.dummy);
  [p.hand, p.dummyHand].forEach((x) => x.suits[p.played.suit].sort((a, b) => b - a));
  const ours = [...p.hand.suits[p.played.suit], ...p.dummyHand.suits[p.played.suit]];
  const trickOk = ![p.played.lead, p.played.east].some((r) => ours.includes(r)) && p.played.lead !== p.played.east
    && Math.max(p.played.you, p.played.dummy) > Math.max(p.played.lead, p.played.east) && p.question.includes("West leads");
  if (!trickOk) { fails++; console.log("FAIL 9♣ first trick", seed); }
  const both = [...p.hand.suits[e], ...p.dummyHand.suits[e]];
  const cards = [p.hand, p.dummyHand].flatMap((x) => x.suits.flatMap((rs, s) => rs.map((r) => `${s}:${r}`)));
  const tops = [0, 1, 2, 3].filter((s) => s !== e).reduce((n, s) => {
    const c = [...p.hand.suits[s], ...p.dummyHand.suits[s]];
    let k = 0; while (c.includes(14 - k)) k++;
    return n + k;
  }, 0);
  const ok = new Set(cards).size === 26 && !both.includes(14) && [13, 12, 11, 10].every((r) => both.includes(r))
    && tops >= 6 && tops <= 8 && [0, 1, 2, 3].every((s) => s === e || p.hand.suits[s][0] === 14 || p.dummyHand.suits[s][0] === 14);
  if (!ok) { fails++; console.log("FAIL 9♣ deal", seed); }
}
passes++;

// Tip 10♣: the book's holdings. Best first leads, and how many tricks.
const bestLeads = (a, b) => { const r = suitTricks(a, b), m = Math.max(...Object.values(r)); return Object.keys(r).filter((c) => r[c] === m).map(Number).sort((x, y) => y - x).join(",") + "=" + m; };
eq("10♣ (i) from ♥K3 → K, four tricks", bestLeads([13, 3], [14, 12, 11, 2]), "13=4");
eq("10♣ (i) from ♥AQJ2 → the 2", bestLeads([14, 12, 11, 2], [13, 3]), "2=4");
eq("10♣ (i) ♥3 first blocks: three tricks", suitTricks([13, 3], [14, 12, 11, 2])[3], 3);
eq("10♣ (ii) ♠AQ3 opposite KJ42: any first card works (overtaking), so never asked", bestLeads([14, 12, 3], [13, 11, 4, 2]), "14,12,3=4");
for (let seed = 1; seed <= 500; seed++) {
  const p = makeProblem(seed, "lowlong");
  const lead = p.leadFrom === "Y" ? p.youCards : p.dummyCards, other = p.leadFrom === "Y" ? p.dummyCards : p.youCards;
  const r = Number(p.best.split(":")[1]);
  const rule = lead.length > other.length ? Math.min(...lead) : Math.max(...lead);
  const all = new Set([...lead, ...other]);
  const ok = p && r === rule && p.answers.includes(p.best) && p.answers.length < lead.length
    && all.size === lead.length + other.length && lead.length !== other.length && p.best.startsWith(p.leadFrom);
  if (!ok) { fails++; console.log("FAIL 10♣", seed, p && p.best); }
}
passes++;

// ---- Part 2: bulk generation ------------------------------------------------
const N = Number(process.env.N || 20000);
const t0 = Date.now();
const byType = {}, answers = {};
for (let seed = 1; seed <= N; seed++) {
  const p = makeProblem(seed);
  if (!p) { fails++; console.log("FAIL no problem for seed", seed); continue; }
  byType[p.type] = (byType[p.type] || 0) + 1;
  const all = p.hand ? p.hand.suits.flatMap((rs, s) => rs.map((r) => `${s}:${r}`)) : null;
  if (all && (all.length !== (p.played ? 12 : 13) || new Set(all).size !== all.length)) { fails++; console.log("FAIL bad hand", seed); }
  if (p.kind === "bid") {
    const legal = legalBids(p.calls);
    if (!p.answers.every((a) => legal.includes(a))) { fails++; console.log("FAIL illegal answer", seed, p.calls, p.answers); }
    answers[p.type + " " + p.answer] = (answers[p.type + " " + p.answer] || 0) + 1;
    const again = makeProblem(seed);
    if (again.answer !== p.answer || again.you !== p.you) { fails++; console.log("FAIL not reproducible", seed); }
  } else if (p.kind === "choice") {
    if (!p.answers.every((a) => p.options.includes(a)) || new Set(p.options).size !== p.options.length) { fails++; console.log("FAIL choice", seed); }
  } else if (p.kind === "suit") {
    for (const a of p.answers) {
      const [who, r] = a.split(":");
      if (!(who === "Y" ? p.youCards : p.dummyCards).includes(Number(r))) { fails++; console.log("FAIL suit answer", seed, a); }
    }
    const all2 = [...p.youCards, ...p.dummyCards];
    if (new Set(all2).size !== all2.length) { fails++; console.log("FAIL duplicate card", seed); }
  } else {
    for (const a of p.answers) {
      const c = parseCard(a);
      if (!p.hand.suits[c.s].includes(c.r)) { fails++; console.log("FAIL answer not in hand", seed, a); }
    }
    if (!p.answers.includes(p.best)) { fails++; console.log("FAIL best not an answer", seed); }
    // Seats: the opening leader sits on declarer's left; cards already played
    // to the trick come from the seats just before yours, clockwise.
    if (p.type === "leadnt" && p.you !== (p.declarer + 1) % 4) { fails++; console.log("FAIL leader seat", seed); }
    if (p.trick) {
      const seats = p.trick.map((t) => t.seat);
      const ok = seats.every((st, i) => (st + seats.length - i) % 4 === p.you);
      if (!ok) { fails++; console.log("FAIL trick order", seed, seats, p.you); }
      const roleOk = { third: [(p.declarer + 1) % 4, p.dummySeat], second: [p.declarer], cover: [p.dummySeat], fourth: [p.dummySeat, (p.declarer + 3) % 4, p.declarer], signal: [(p.declarer + 1) % 4, p.dummySeat] }[p.type];
      if (JSON.stringify(roleOk) !== JSON.stringify(seats)) { fails++; console.log("FAIL trick roles", seed, p.type); }
      if (p.dummySeat !== (p.declarer + 2) % 4) { fails++; console.log("FAIL dummy seat", seed); }
      const led = parseCard(p.trick[0].card);
      if (p.follow !== led.s) { fails++; console.log("FAIL follow suit", seed); }
    }
  }
  if (!p.why || !p.card) { fails++; console.log("FAIL missing explanation", seed); }
}
const ms = Date.now() - t0;
console.log(`\nGenerated ${N} problems in ${ms} ms (${(ms / N).toFixed(2)} ms each).`);
console.log("By type:", byType);
console.log(`Types never produced: ${TYPES.map((t) => t.key).filter((k) => !byType[k]).join(", ") || "none"}`);
if (process.env.SHOW) console.log(Object.entries(answers).sort().map(([k, v]) => `${k}: ${v}`).join("\n"));
console.log(fails ? `\n${fails} FAILED, ${passes} rule checks passed` : `\nALL PASS (${passes} rule checks + bulk)`);
process.exit(fails ? 1 : 0);
