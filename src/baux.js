/* ============================================================================
 *  ENTREPRISE KIBEGNON · SUIVI D'ÉQUIPE — registre des baux (versions 38 et 39)
 *  Règles de suivi d'un bail : échéance, renouvellement, enregistrement,
 *  révision du loyer, cohérence avec la fiche du lot. Sans interface : ces
 *  règles servent au registre, au dossier du locataire et aux tests.
 * ==========================================================================*/

export const USAGES = { habitation: "Bail à usage d'habitation", professionnel: "Bail à usage professionnel" };
export const STATUTS_BAIL = {
  projet:    { label: "En préparation", color: "#64748B" },
  en_cours:  { label: "En cours",       color: "#2F6B1A" },
  renouvele: { label: "Renouvelé",      color: "#1F5C82" },
  resilie:   { label: "Résilié",        color: "#94A3B8" },
  expire:    { label: "Terminé",        color: "#94A3B8" },
};
export const NIVEAUX_BAIL = {
  rouge:  { label: "Urgent",      color: "#B5171D", bg: "#FDECEC", ordre: 0 },
  orange: { label: "À préparer",  color: "#B7791F", bg: "#FFF8EC", ordre: 1 },
  info:   { label: "À noter",     color: "#1F5C82", bg: "#EFF6FF", ordre: 2 },
};

const iso = (d) => { const x = d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T00:00:00Z`); return x.toISOString().slice(0, 10); };
export const jourIso = (t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
export const fmtDate = (x) => (x ? String(x).slice(0, 10).split("-").reverse().join("/") : "—");
/* Jours entre deux dates (b - a) */
export const joursEntre = (a, b) => Math.round((Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`)) / 86400000);
/* Ajoute des mois à une date, en restant au dernier jour du mois si besoin (31/01 + 1 mois → 28 ou 29/02) */
export function ajouterMois(date, n) {
  const [y, m, d] = String(date).slice(0, 10).split("-").map(Number);
  const cible = new Date(Date.UTC(y, m - 1 + Number(n || 0), 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(d, dernier));
  return iso(cible);
}
export const ajouterJours = (date, n) => iso(new Date(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) + Number(n || 0) * 86400000));
/* Fin d'un bail : veille de l'anniversaire (du 01/03/2026 pour 12 mois → 28/02/2027) */
export const finDuBail = (debut, mois) => (debut && Number(mois) > 0 ? ajouterJours(ajouterMois(debut, mois), -1) : "");

export const bailActif = (b) => ["en_cours", "projet"].includes(b?.status);

/* ══ BAUX ANCIENS RECONDUITS TACITEMENT (v39) ══
   Un bail se saisit une seule fois, à partir de son contrat d'origine : date
   de prise d'effet, durée initiale, reconduction tacite et durée de chaque
   reconduction. Les périodes successives se calculent jusqu'à aujourd'hui ;
   l'échéance suivie est celle de la période en cours. Les révisions du loyer
   forment l'historique des loyers. */
const ordreDates = (a, b) => String(a.date || "").localeCompare(String(b.date || ""));
export const historiqueLoyers = (b) => (Array.isArray(b?.rentHistory) ? b.rentHistory : [])
  .filter((h) => h && h.date && Number(h.loyer) > 0).map((h) => ({ date: String(h.date).slice(0, 10), loyer: Number(h.loyer), motif: h.motif || "" })).sort(ordreDates);
/* Loyer d'origine : saisi, sinon déduit (loyer avant la première révision, ou loyer actuel) */
export const loyerOrigine = (b) => Number(b?.initialRent) || (historiqueLoyers(b)[0] ? 0 : Number(b?.rent) || 0);
/* Loyer appliqué à une date */
export function loyerA(b, date) {
  const h = historiqueLoyers(b).filter((x) => x.date <= String(date).slice(0, 10));
  return h.length ? h[h.length - 1].loyer : loyerOrigine(b) || Number(b?.rent) || 0;
}
/* Dernière révision : la plus récente de l'historique (ou la date saisie dans les versions précédentes) */
export const derniereRevision = (b) => [b?.lastRevisionOn, ...historiqueLoyers(b).map((h) => h.date)].filter(Boolean).sort().pop() || "";

/* Périodes successives du bail jusqu'à la date du jour */
export function periodesBail(b, today = jourIso()) {
  if (!b?.startsOn) return [];
  const finInitiale = b.endsOn || finDuBail(b.startsOn, b.durationMonths || 12);
  if (!finInitiale) return [];
  const out = [{ n: 0, nature: "initiale", debut: String(b.startsOn).slice(0, 10), fin: finInitiale }];
  const pas = Number(b.renewalMonths) || Number(b.durationMonths) || 12;
  const limite = b.endedOn && ["resilie", "expire"].includes(b.status) ? String(b.endedOn).slice(0, 10) : today;
  if (b.tacitRenewal !== false && ["en_cours", "resilie", "expire", "renouvele"].includes(b.status)) {
    while (out[out.length - 1].fin < limite && out.length < 400) {
      const debut = ajouterJours(out[out.length - 1].fin, 1);
      out.push({ n: out.length, nature: "reconduction", debut, fin: finDuBail(debut, pas) });
    }
  }
  return out.map((p) => ({ ...p, loyer: loyerA(b, p.debut), enCours: p.debut <= today && today <= p.fin }));
}
/* Situation d'un bail à une date : période en cours, reconductions, ancienneté, révision */
export function situationBail(b, today = jourIso()) {
  const periodes = periodesBail(b, today);
  const courante = periodes.find((p) => p.enCours) || periodes[periodes.length - 1] || null;
  const nbReconductions = periodes.filter((p) => p.nature === "reconduction" && p.debut <= today).length;
  const mois = b?.startsOn ? Math.max(0, Math.floor(joursEntre(b.startsOn, today) / 30.4375)) : 0;
  const rev = derniereRevision(b);
  const base = rev || b?.startsOn || "";
  const revisionLe = base ? ajouterMois(base, 36) : "";
  return {
    periodes, courante, nbReconductions, echeance: courante?.fin || b?.endsOn || "",
    anciennete: { ans: Math.floor(mois / 12), mois: mois % 12 }, derniereRevision: rev, revisionLe,
    revisionPossible: b?.usage === "habitation" && !!revisionLe && revisionLe <= today,
    loyerOrigine: loyerOrigine(b), revisions: historiqueLoyers(b),
  };
}
export const ancienneteTexte = ({ ans, mois }) => [ans ? `${ans} an${ans > 1 ? "s" : ""}` : "", mois ? `${mois} mois` : ""].filter(Boolean).join(" et ") || "moins d'un mois";

/* Lieu d'enregistrement du bail (pratique de l'agence) : aux impôts pour un bail
   professionnel ou un bail d'habitation dont le loyer mensuel atteint
   500 000 F CFA ; à la mairie pour les autres baux d'habitation. */
export const SEUIL_IMPOTS = 500000;
export const LIEUX_ENREGISTREMENT = { impots: "aux impôts", mairie: "à la mairie" };
export const lieuEnregistrement = (b) => (b?.usage === "professionnel" || (Number(b?.rent) || 0) >= SEUIL_IMPOTS ? "impots" : "mairie");

/* Ligne de base → forme de l'application */
export const mBail = (r) => ({
  id: r.id, ref: r.ref || "", unitId: r.unit_id || "", propertyId: r.property_id || "", tenantName: r.tenant_name || "", tenantPhone: r.tenant_phone || "",
  tenantEmail: r.tenant_email || "", usage: r.usage || "habitation", signedOn: r.signed_on || "", startsOn: r.starts_on || "", durationMonths: Number(r.duration_months) || 0,
  endsOn: r.ends_on || "", tacitRenewal: r.tacit_renewal !== false, rent: Number(r.rent) || 0, depositMonths: Number(r.deposit_months) || 0,
  advanceMonths: Number(r.advance_months) || 0, registeredOn: r.registered_on || "", registrationRef: r.registration_ref || "",
  lastRevisionOn: r.last_revision_on || "", status: r.status || "en_cours", endedOn: r.ended_on || "", previousId: r.previous_id || "",
  notes: r.notes || "", createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  renewalMonths: Number(r.renewal_months) || 0, initialRent: Number(r.initial_rent) || 0, rentHistory: Array.isArray(r.rent_history) ? r.rent_history : [],
  toCheck: r.to_check === true,
});
export const versBase = (f) => ({
  unit_id: f.unitId || null, property_id: f.propertyId || null, tenant_name: (f.tenantName || "").trim(), tenant_phone: (f.tenantPhone || "").trim(),
  tenant_email: (f.tenantEmail || "").trim().toLowerCase(), usage: f.usage || "habitation", signed_on: f.signedOn || null, starts_on: f.startsOn || null,
  duration_months: Math.max(0, Math.round(Number(f.durationMonths) || 0)), ends_on: f.endsOn || null, tacit_renewal: f.tacitRenewal !== false,
  rent: Math.max(0, Number(f.rent) || 0), deposit_months: Math.max(0, Number(f.depositMonths) || 0), advance_months: Math.max(0, Number(f.advanceMonths) || 0),
  registered_on: f.registeredOn || null, registration_ref: (f.registrationRef || "").trim(), last_revision_on: f.lastRevisionOn || null,
  status: f.status || "en_cours", ended_on: f.endedOn || null, previous_id: f.previousId || null, notes: f.notes || "",
  /* v39 : reconductions, loyer d'origine, révisions ; la dernière révision suit l'historique */
  renewal_months: Number(f.renewalMonths) > 0 ? Math.round(Number(f.renewalMonths)) : null, initial_rent: Number(f.initialRent) > 0 ? Number(f.initialRent) : null,
  rent_history: historiqueLoyers(f), to_check: f.toCheck === true,
  ...(historiqueLoyers(f).length ? { last_revision_on: historiqueLoyers(f).pop().date } : {}),
});

/* Contrôle d'un bail avant enregistrement */
export function validerBail(f) {
  const e = [];
  if (!(f.tenantName || "").trim()) e.push("Indiquez le nom du locataire.");
  if (!f.startsOn) e.push("Indiquez la date de prise d'effet du bail.");
  if (f.endsOn && f.startsOn && f.endsOn < f.startsOn) e.push("La fin de la période initiale est antérieure à la prise d'effet.");
  if (historiqueLoyers(f).some((h) => f.startsOn && h.date < f.startsOn)) e.push("Une révision du loyer est datée d'avant l'origine du bail.");
  if (!(Number(f.rent) > 0)) e.push("Indiquez le loyer mensuel.");
  if (f.usage === "habitation" && (Number(f.depositMonths) > 2 || Number(f.advanceMonths) > 2))
    e.push("Bail d'habitation : la caution et l'avance ne peuvent dépasser deux mois de loyer chacune (Code de la Construction et de l'Habitat, art. 415 et 416).");
  return e;
}

/* Alertes de suivi d'UN bail à une date donnée */
export function alertesBail(b, today = jourIso()) {
  const out = [];
  const push = (code, niveau, titre, detail) => out.push({ code, niveau, titre, detail, bailId: b.id, ref: b.ref, nom: b.tenantName });
  if (!bailActif(b)) return out;
  if (b.status === "projet") push("projet", "orange", "Bail en préparation, pas encore signé", "Faites-le signer avant l'entrée dans les lieux, puis passez-le « en cours ».");
  if (b.toCheck) push("a_verifier", "orange", "Bail repris automatiquement : à vérifier",
    "Contrôlez sur le contrat la date d'origine, la durée, la reconduction et les révisions du loyer, puis enregistrez la fiche du bail.");
  const sit = situationBail(b, today);
  const fin = sit.echeance;
  if (!fin) push("fin_inconnue", "orange", "Date de fin non renseignée", "Indiquez la durée ou la date de fin pour que l'échéance soit suivie.");
  else {
    const j = joursEntre(today, fin);
    const reconduit = b.tacitRenewal !== false && b.status === "en_cours" && sit.nbReconductions > 0;
    const quoi = reconduit ? "Échéance de la période en cours" : "Fin du bail";
    if (j < 0) push("echu", "rouge", `Bail échu depuis le ${fmtDate(fin)}`,
      "Renouvelez-le ou constatez la fin du bail et le départ du locataire.");
    else if (j <= 30) push("fin_30", "rouge", `${quoi} dans ${j} jour(s), le ${fmtDate(fin)}`,
      b.tacitRenewal !== false ? "Sans congé, le bail sera reconduit tacitement. Décidez avec le propriétaire : reconduction, révision du loyer ou congé." : "Décidez du renouvellement avec le propriétaire et prévenez le locataire.");
    else if (j <= 90) push("fin_90", "orange", `${quoi} le ${fmtDate(fin)} (dans ${j} jours)`,
      b.tacitRenewal !== false ? "Préparez la suite : reconduction tacite, révision du loyer (avec son préavis) ou congé." : "Préparez le renouvellement : accord du propriétaire, loyer, nouveau contrat.");
    /* Bail professionnel (OHADA) : le preneur demande le renouvellement au plus tard trois mois avant l'échéance */
    if (b.usage === "professionnel" && j >= 0 && j <= 180)
      push("pro_renouvellement", j <= 90 ? "rouge" : "orange", "Bail professionnel : renouvellement à demander",
        `Le preneur qui veut le renouvellement doit le demander au plus tard trois mois avant l'échéance, soit avant le ${fmtDate(ajouterMois(fin, -3))} (Acte uniforme OHADA relatif au droit commercial général, art. 124).`);
  }
  if (!b.signedOn) push("non_signe", b.status === "projet" ? "info" : "orange", "Date de signature non renseignée", "Indiquez la date de signature du contrat.");
  if (!b.registeredOn && b.status === "en_cours") {
    const lieu = lieuEnregistrement(b);
    push("non_enregistre", "orange", `Enregistrement ${LIEUX_ENREGISTREMENT[lieu]} non renseigné`,
      lieu === "impots"
        ? `${b.usage === "professionnel" ? "Bail professionnel" : `Bail d'habitation à ${SEUIL_IMPOTS.toLocaleString("fr-FR")} F CFA de loyer ou plus`} : indiquez la date et la référence de son enregistrement aux impôts.`
        : `Bail d'habitation à moins de ${SEUIL_IMPOTS.toLocaleString("fr-FR")} F CFA de loyer : indiquez la date et la référence de son enregistrement à la mairie.`);
  }
  /* Habitation : loyer révisable tous les trois ans, avec un préavis de trois mois (CCH, art. 423 et 424) */
  if (b.usage === "habitation" && sit.revisionLe) {
    const j = joursEntre(today, sit.revisionLe);
    if (j <= 90) push("revision", "info", j <= 0 ? `Révision du loyer possible depuis le ${fmtDate(sit.revisionLe)}` : `Révision du loyer possible à partir du ${fmtDate(sit.revisionLe)}`,
      `${sit.derniereRevision ? `Dernière révision le ${fmtDate(sit.derniereRevision)}` : `Aucune révision depuis l'origine du bail (${fmtDate(b.startsOn)})`}. Le loyer d'habitation peut être révisé tous les trois ans, avec un préavis de trois mois (Code de la Construction et de l'Habitat, art. 423 et 424).`);
  }
  return out;
}

/* Suivi de l'ensemble : alertes de chaque bail et cohérence avec les lots */
export function suiviBaux({ baux = [], units = [], properties = [], today = jourIso() }) {
  const out = [];
  const propName = (id) => properties.find((p) => p.id === id)?.name || "";
  const actifs = baux.filter(bailActif);
  baux.forEach((b) => alertesBail(b, today).forEach((a) => out.push({ ...a, unitId: b.unitId, propertyId: b.propertyId, bien: propName(b.propertyId) })));
  const norm = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  units.forEach((u) => {
    const occupe = (u.tenantName || "").trim() && u.status !== "vacant";
    const duLot = actifs.filter((b) => b.unitId === u.id);
    if (occupe && !duLot.length)
      out.push({ code: "sans_bail", niveau: "rouge", titre: `${u.tenantName} (${u.label}) : aucun bail enregistré`, detail: "Locataire en place sans bail dans le registre : créez son bail pour suivre son dossier.",
        unitId: u.id, propertyId: u.propertyId, bien: propName(u.propertyId), nom: u.tenantName });
    if (duLot.length > 1)
      out.push({ code: "deux_baux", niveau: "rouge", titre: `${u.label} : ${duLot.length} baux en cours`, detail: `${duLot.map((b) => b.ref).join(", ")} : un seul bail peut être en cours sur un lot. Clôturez l'ancien.`,
        unitId: u.id, propertyId: u.propertyId, bien: propName(u.propertyId), nom: u.tenantName });
    duLot.forEach((b) => {
      if (occupe && norm(b.tenantName) !== norm(u.tenantName))
        out.push({ code: "nom_different", niveau: "orange", titre: `${b.ref} : locataire différent de la fiche du lot`, detail: `« ${b.tenantName} » au bail, « ${u.tenantName} » sur la fiche du lot ${u.label}.`,
          bailId: b.id, ref: b.ref, unitId: u.id, propertyId: u.propertyId, bien: propName(u.propertyId), nom: b.tenantName });
      if (!occupe)
        out.push({ code: "lot_vacant", niveau: "orange", titre: `${b.ref} en cours sur un lot vacant`, detail: `Le lot ${u.label} est vacant : constatez la fin du bail de ${b.tenantName}.`,
          bailId: b.id, ref: b.ref, unitId: u.id, propertyId: u.propertyId, bien: propName(u.propertyId), nom: b.tenantName });
      if (Number(u.rent) > 0 && Math.abs(Number(u.rent) - b.rent) > 0.5)
        out.push({ code: "loyer_different", niveau: "info", titre: `${b.ref} : loyer différent de la fiche du lot`, detail: `${b.rent.toLocaleString("fr-FR")} F CFA au bail, ${Number(u.rent).toLocaleString("fr-FR")} F CFA sur la fiche (révision à reporter ?).`,
          bailId: b.id, ref: b.ref, unitId: u.id, propertyId: u.propertyId, bien: propName(u.propertyId), nom: b.tenantName });
    });
  });
  return out.sort((a, b) => NIVEAUX_BAIL[a.niveau].ordre - NIVEAUX_BAIL[b.niveau].ordre || (a.bien || "").localeCompare(b.bien || ""));
}

/* Bail proposé pour un lot occupé qui n'en a pas encore (reprise de l'existant).
   La date d'entrée de la fiche sert d'origine ; une fin de fiche n'est reprise comme fin
   de période initiale que si elle reste dans une durée de bail habituelle (3 ans au plus).
   Le bail est marqué « à vérifier » tant qu'il n'a pas été contrôlé sur le contrat. */
export function bailDepuisLot(u) {
  const debut = u.leaseStart ? String(u.leaseStart).slice(0, 10) : "";
  const finFiche = u.leaseEnd ? String(u.leaseEnd).slice(0, 10) : "";
  const moisFiche = debut && finFiche ? Math.round(joursEntre(debut, ajouterJours(finFiche, 1)) / 30.4375) : 0;
  const duree = moisFiche >= 1 && moisFiche <= 36 ? moisFiche : 12;
  return {
    unitId: u.id, propertyId: u.propertyId, tenantName: u.tenantName || "", tenantPhone: u.tenantPhone || "", tenantEmail: u.tenantEmail || "",
    usage: ["bureau", "magasin", "local_commercial", "commerce", "entrepot"].includes(u.kind) ? "professionnel" : "habitation",
    startsOn: debut, durationMonths: duree, endsOn: debut ? finDuBail(debut, duree) : "", tacitRenewal: true, renewalMonths: duree,
    rent: Number(u.rent) || 0, depositMonths: u.deposit && Number(u.rent) ? Math.round((Number(u.deposit) / Number(u.rent)) * 10) / 10 : 2,
    advanceMonths: Number(u.advanceMonths) || 2, status: "en_cours", toCheck: true,
    notes: "Bail repris de la fiche du lot : vérifiez sur le contrat la date d'origine, la durée, la reconduction et les révisions du loyer.",
  };
}

/* Renouvellement : nouveau bail qui commence le lendemain de la fin du précédent */
export function bailRenouvele(b, { rent, durationMonths } = {}) {
  /* Un bail reconduit tacitement se renouvelle au terme de sa période en cours */
  const finCourante = situationBail(b).echeance || b.endsOn;
  const debut = finCourante ? ajouterJours(finCourante, 1) : jourIso();
  const mois = Number(durationMonths || b.durationMonths || 12);
  return {
    unitId: b.unitId, propertyId: b.propertyId, tenantName: b.tenantName, tenantPhone: b.tenantPhone, tenantEmail: b.tenantEmail, usage: b.usage,
    startsOn: debut, durationMonths: mois, endsOn: finDuBail(debut, mois), tacitRenewal: b.tacitRenewal, renewalMonths: b.renewalMonths || 0, rent: Number(rent ?? b.rent) || 0,
    initialRent: Number(rent ?? b.rent) || 0, depositMonths: b.depositMonths, advanceMonths: b.advanceMonths, rentHistory: [],
    /* La dernière révision du bail précédent reste la référence pour la prochaine révision */
    lastRevisionOn: Number(rent ?? b.rent) !== b.rent ? debut : derniereRevision(b),
    status: "projet", previousId: b.id, notes: `Renouvellement du bail ${b.ref}.`,
  };
}
