import { Router } from 'express';
import { z } from 'zod';

import { ANNEE_MODES } from '@mha-bs/shared';

import { authJwt } from '../../middlewares/authJwt.js';
import { validate } from '../../middlewares/validate.js';
import { buildExportWorkbook, type ExportScope } from '../../services/excelExportService.js';
import { buildRapportSuivi } from '../../services/rapportSuiviService.js';

export const exportRoutes = Router();

const scopeSchema = z.object({
  scope: z.enum(['all', 'directives', 'recommandations', 'activite']).default('all'),
});

const rapportQuerySchema = z.object({
  annee: z.coerce.number().int().gte(2020).lte(2100).optional(),
  anneeMode: z.enum(ANNEE_MODES).default('active'),
});

/**
 * GET /api/export?scope=all|directives|recommandations|activite
 * Renvoie un fichier .xlsx binaire au format historique (6 onglets pour 'all') :
 *   PLAN, Suivi Recom Copil, Suivi Recom CNGI, Réf sur l'ASS,
 *   Sui FeuilleR Ref Inst, Suivi Rtechnique.
 * Directement réimportable via /api/import.
 */
exportRoutes.get('/', authJwt, validate(scopeSchema, 'query'), async (req, res, next) => {
  try {
    const q = req.query as unknown as { scope: ExportScope };
    const { buffer, filename } = await buildExportWorkbook(q.scope);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/export/rapport-suivi?annee=YYYY&anneeMode=active|creation|echeance
 * Renvoie un rapport de suivi Word (.docx) sur le modèle du rapport FOCUS :
 * introduction, directives en cours / réalisées / en attente (tableaux +
 * pourcentages calculés), recommandations. Sans `annee`, couvre toutes les années.
 */
exportRoutes.get(
  '/rapport-suivi',
  authJwt,
  validate(rapportQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as z.infer<typeof rapportQuerySchema>;
      const { buffer, filename } = await buildRapportSuivi({
        annee: q.annee,
        anneeMode: q.anneeMode,
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);
