/**
 * Génère le « Rapport de Suivi de l'Avancement des Directives Présidentielles »
 * au format Word (.docx), sur le modèle du rapport historique du BS MHA
 * (plateforme FOCUS).
 *
 * Structure produite :
 *   A. Introduction (texte de cadrage éditable)
 *   B. Directives en cours de réalisation   (tableau + % calculé)
 *   C. Directives réalisées                 (tableau + % calculé)
 *   D. Directives en attente                (tableau + % calculé)
 *   E. Recommandations                      (liste à puces éditable)
 *
 * Les tableaux et pourcentages sont alimentés en direct depuis la base ; le
 * texte narratif est un point de départ que l'utilisateur finalise dans Word.
 *
 * Les dates sont formatées côté SQL (to_char) pour éviter tout décalage de
 * fuseau horaire lors du passage par un objet Date JS (cf. lib/dateOnly.ts).
 */
import type { AnneeMode } from '@mha-bs/shared';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';

import { queryAll } from '../db/query.js';
import { aujourdhuiYmd } from '../lib/dateOnly.js';
import { directiveAnneeClause } from '../lib/directiveAnneeFilter.js';

// =============================================================================
// Libellés & couleurs (alignés sur l'app : cf. BsRencontreView / export Excel)
// =============================================================================

const ETAT_LABEL: Record<string, string> = {
  realisee: 'Réalisée',
  enCours: 'En cours',
  attente: 'En attente',
  ineligible: 'Inéligible',
};

const ETAT_FILL: Record<string, string> = {
  realisee: 'D1FAE5',
  enCours: 'FEF3C7',
  attente: 'DBEAFE',
  ineligible: 'E5E7EB',
};

const TYPE_RENCONTRE_LABEL: Record<string, string> = {
  conseilMinistres: 'Conseil des ministres',
  conseilInterMinisteriel: 'Conseil inter-ministériel',
  coordinationSggSg: 'Coordination SGG/SG',
  copil: 'COPIL',
  cngi: 'CNGI',
  reunionTechnique: 'Réunion technique',
  commissionAn: 'Commission AN',
};

const NAVY = '0F172A';
const GREY = '64748B';
const BORDER_COLOR = 'CBD5E1';

// =============================================================================
// Données
// =============================================================================

interface RapportRow {
  dateRencontreFr: string | null;
  typeRencontre: string | null;
  texteDirective: string;
  codeDirective: string;
  echeanceFr: string | null;
  etat: string;
  responsableCode: string | null;
  responsableName: string | null;
}

export interface RapportSuiviOptions {
  annee?: number;
  anneeMode?: AnneeMode;
}

async function fetchRows(opts: RapportSuiviOptions): Promise<RapportRow[]> {
  const params: unknown[] = [];
  let where = '';
  if (opts.annee !== undefined) {
    params.push(opts.annee);
    where = `WHERE ${directiveAnneeClause(opts.anneeMode ?? 'active', params.length, false)}`;
  }
  return queryAll<RapportRow>(
    `SELECT to_char(r."dateRencontre", 'DD-MM-YYYY') AS "dateRencontreFr",
            r."typeRencontre",
            d."texteDirective",
            d."codeDirective",
            to_char(d."echeance", 'DD-MM-YYYY') AS "echeanceFr",
            d."etat",
            dir."code"     AS "responsableCode",
            dir."fullName" AS "responsableName"
     FROM "directives" d
     LEFT JOIN "rencontres" r ON r."id" = d."rencontreId"
     LEFT JOIN "directions" dir ON dir."id" = d."responsableId"
     ${where}
     ORDER BY r."dateRencontre" ASC NULLS LAST, d."codeDirective" ASC`,
    params,
  );
}

// =============================================================================
// Helpers de formatage
// =============================================================================

/** Pourcentage en français : 20/54 -> "37,04 %" (espace insécable). */
function fmtPct(n: number, total: number): string {
  if (total === 0) return '0,00 %';
  return `${((n / total) * 100).toFixed(2).replace('.', ',')} %`;
}

/** YYYY-MM-DD -> DD-MM-YYYY. */
function ymdToFr(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}-${m}-${y}`;
}

// =============================================================================
// Blocs de document réutilisables
// =============================================================================

function h1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 140 },
    children: [new TextRun({ text, bold: true, color: NAVY })],
  });
}

function para(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 140, line: 276 },
    children: [new TextRun({ text, size: 22 })],
  });
}

function bullet(text: string): Paragraph {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 60, line: 264 },
    children: [new TextRun({ text, size: 22 })],
  });
}

// =============================================================================
// Tableau des directives
// =============================================================================

const BORDER = { style: BorderStyle.SINGLE, size: 2, color: BORDER_COLOR };
const TABLE_BORDERS = {
  top: BORDER,
  bottom: BORDER,
  left: BORDER,
  right: BORDER,
  insideHorizontal: BORDER,
  insideVertical: BORDER,
};
const CELL_MARGINS = { top: 40, bottom: 40, left: 70, right: 70 };

const COLUMNS: { label: string; width: number }[] = [
  { label: 'Date rencontre', width: 11 },
  { label: 'Type rencontre', width: 15 },
  { label: 'Directive', width: 42 },
  { label: 'Responsable', width: 12 },
  { label: 'Échéance', width: 10 },
  { label: 'État', width: 10 },
];

function headerCell(label: string, width: number): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGINS,
    children: [
      new Paragraph({
        children: [new TextRun({ text: label, bold: true, color: 'FFFFFF', size: 16 })],
      }),
    ],
  });
}

function dataCell(
  text: string,
  width: number,
  opts: { fill?: string; bold?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {},
): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    ...(opts.fill ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill } } : {}),
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGINS,
    children: [
      new Paragraph({
        alignment: opts.align,
        children: [new TextRun({ text, size: 16, bold: opts.bold })],
      }),
    ],
  });
}

function buildTable(rows: RapportRow[]): Table {
  const header = new TableRow({
    tableHeader: true,
    children: COLUMNS.map((c) => headerCell(c.label, c.width)),
  });

  const bodyRows =
    rows.length === 0
      ? [
          new TableRow({
            children: [
              new TableCell({
                columnSpan: COLUMNS.length,
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: 'Aucune directive dans cette catégorie.',
                        italics: true,
                        color: GREY,
                        size: 16,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ]
      : rows.map(
          (r) =>
            // Largeurs tirées de COLUMNS pour rester synchronisées avec l'en-tête.
            new TableRow({
              children: [
                dataCell(r.dateRencontreFr ?? '—', COLUMNS[0].width, { align: AlignmentType.CENTER }),
                dataCell(
                  TYPE_RENCONTRE_LABEL[r.typeRencontre ?? ''] ?? r.typeRencontre ?? '—',
                  COLUMNS[1].width,
                ),
                dataCell(r.texteDirective, COLUMNS[2].width, { align: AlignmentType.LEFT }),
                dataCell(r.responsableCode ?? '—', COLUMNS[3].width, { align: AlignmentType.CENTER }),
                dataCell(r.echeanceFr ?? '—', COLUMNS[4].width, { align: AlignmentType.CENTER }),
                dataCell(ETAT_LABEL[r.etat] ?? r.etat, COLUMNS[5].width, {
                  fill: ETAT_FILL[r.etat],
                  bold: true,
                  align: AlignmentType.CENTER,
                }),
              ],
            }),
        );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [header, ...bodyRows],
  });
}

// =============================================================================
// Builder principal
// =============================================================================

export async function buildRapportSuivi(opts: RapportSuiviOptions): Promise<{
  buffer: Buffer;
  filename: string;
  counts: { enCours: number; realisee: number; attente: number; ineligible: number; total: number };
}> {
  const rows = await fetchRows(opts);

  const enCours = rows.filter((r) => r.etat === 'enCours');
  const realisee = rows.filter((r) => r.etat === 'realisee');
  const attente = rows.filter((r) => r.etat === 'attente');
  const ineligible = rows.filter((r) => r.etat === 'ineligible');
  // Dénominateur = directives « planifiées » = 3 états suivis (hors inéligible),
  // conformément à la méthodologie du rapport historique.
  const total = enCours.length + realisee.length + attente.length;

  const todayYmd = aujourdhuiYmd();
  const generatedFr = ymdToFr(todayYmd);
  const periodeLabel = opts.annee !== undefined ? `Année ${opts.annee}` : 'Toutes les années';

  const children: (Paragraph | Table)[] = [];

  // -- Bloc titre --
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: 'RAPPORT DE SUIVI DE L’AVANCEMENT DES DIRECTIVES PRÉSIDENTIELLES',
          bold: true,
          size: 30,
          color: NAVY,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        new TextRun({ text: 'à travers la plateforme « FOCUS »', italics: true, size: 24, color: '334155' }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: 'Ministère de l’Hydraulique et de l’Assainissement — Bureau de Suivi',
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
      children: [
        new TextRun({ text: `${periodeLabel} · Généré le ${generatedFr}`, size: 20, color: GREY }),
      ],
    }),
  );

  // -- A. Introduction --
  children.push(
    h1('A. Introduction'),
    para(
      'Le présent rapport a pour objectif de fournir un suivi détaillé de l’état d’avancement des ' +
        'directives présidentielles mises en place par la Primature, à travers la plateforme dénommée ' +
        '« FOCUS ». Ces directives sont des mesures clés visant à orienter les politiques publiques et à ' +
        'atteindre des objectifs spécifiques pour le développement économique, social et administratif du pays.',
    ),
    para(
      'Suite à la note d’instructions primatoriales, tous les ministères ont été chargés de créer des ' +
        'bureaux de suivi responsables de la surveillance des instructions issues du Conseil hebdomadaire ' +
        'des ministres, du Conseil présidentiel ainsi que des décisions primatoriales découlant des réunions ' +
        'interministérielles. Dans ce contexte, le Ministère de l’Hydraulique et de l’Assainissement, via la ' +
        'plateforme FOCUS, a mandaté le Bureau de Suivi pour assurer l’exécution des directives relevant de ses ' +
        'compétences.',
    ),
    para(
      `Ce rapport porte sur ${total} directive(s) planifiée(s) (${periodeLabel.toLowerCase()}). Il présente ` +
        'successivement les directives en cours de réalisation, celles déjà réalisées, puis celles en attente, ' +
        'avant de proposer des recommandations d’actions correctives.',
    ),
  );

  // -- B. En cours --
  children.push(
    h1('B. Directives en cours de réalisation'),
    para(
      `Parmi les ${total} directive(s) planifiée(s), ${enCours.length} — soit ${fmtPct(enCours.length, total)} — ` +
        'sont actuellement en cours de réalisation. Leur mise en œuvre nécessite une coordination étroite entre ' +
        'les différentes structures concernées afin d’éviter tout retard sur les échéances fixées.',
    ),
    buildTable(enCours),
  );

  // -- C. Réalisées --
  children.push(
    h1('C. Directives réalisées'),
    para(
      `${realisee.length} directive(s), soit ${fmtPct(realisee.length, total)}, ont été réalisées. Ce résultat ` +
        'traduit une progression significative des objectifs fixés ; il reste néanmoins à compléter les pièces ' +
        'justificatives nécessaires à l’approbation définitive des directives concernées.',
    ),
    buildTable(realisee),
  );

  // -- D. En attente --
  const attenteChildren: (Paragraph | Table)[] = [
    h1('D. Directives en attente'),
    para(
      `${attente.length} directive(s), soit ${fmtPct(attente.length, total)}, sont actuellement en attente. ` +
        'Leur traitement dépend d’instructions complémentaires des autorités ou d’éléments extérieurs au Bureau de Suivi.',
    ),
    buildTable(attente),
  ];
  if (ineligible.length > 0) {
    attenteChildren.push(
      para(
        `Par ailleurs, ${ineligible.length} directive(s) sont considérées comme inéligibles et n’entrent pas ` +
          'dans le périmètre du calcul des pourcentages ci-dessus.',
      ),
    );
  }
  children.push(...attenteChildren);

  // -- E. Recommandations --
  children.push(
    h1('E. Recommandations'),
    bullet('Identifier toutes les pièces justificatives et les charger sur la plateforme.'),
    bullet('Surveiller de près les directives dont la date d’échéance est proche.'),
    bullet('Organiser une réunion mensuelle avec le Secrétaire Général pour mettre à jour la plateforme.'),
    bullet('Échanger avec les structures sectorielles avant de charger les directives dans la plateforme.'),
    bullet(
      'Tenir une réunion spécifique sur les directives issues du conseil interministériel relatif à l’AEP, ' +
        'afin d’éclairer l’autorité sur certains aspects techniques.',
    ),
  );

  const doc = new Document({
    creator: 'MHA · Bureau de Suivi',
    title: 'Rapport de suivi des directives présidentielles',
    description: `Rapport de suivi FOCUS — ${periodeLabel}`,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const suffix = opts.annee !== undefined ? String(opts.annee) : 'toutes-annees';
  const filename = `rapport-suivi-mha-${suffix}-${todayYmd}.docx`;

  return {
    buffer,
    filename,
    counts: {
      enCours: enCours.length,
      realisee: realisee.length,
      attente: attente.length,
      ineligible: ineligible.length,
      total,
    },
  };
}
