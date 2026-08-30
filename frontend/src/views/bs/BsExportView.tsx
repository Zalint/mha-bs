import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Package,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ApiClientError, api } from '../../lib/apiClient.js';
import { cn } from '../../lib/cn.js';
import { env } from '../../lib/env.js';
import { useAuthStore } from '../../stores/authStore.js';

type Scope = 'all' | 'directives' | 'recommandations' | 'activite';

interface CardDef {
  scope: Scope;
  title: string;
  description: string;
  sheets: string[];
  icon: LucideIcon;
  accent: string;
  primary?: boolean;
}

const CARDS: CardDef[] = [
  {
    scope: 'all',
    title: 'Backup complet (réimportable)',
    description:
      "Classeur complet de l'application — toutes les données nécessaires pour un re-import : directives, recommandations COPIL/CNGI/Réformes, réunions, missions, interpellations, députés, sessions, directions et tous les référentiels de configuration. Sommaire en première page.",
    sheets: [
      'Sommaire',
      'PLAN',
      'Suivi Recom Copil',
      'Suivi Recom CNGI',
      "Réf sur l'ASS",
      'Sui FeuilleR Ref Inst',
      'Suivi Rtechnique',
      'Missions terrain',
      'Ouvrages visités',
      'Interpellations',
      'Députés',
      'Sessions parlementaires',
      'Directions',
      'Référentiels',
    ],
    icon: Package,
    accent: 'bg-primary-100 text-primary-700 border-primary',
    primary: true,
  },
  {
    scope: 'directives',
    title: 'Directives présidentielles',
    description:
      'Toutes les directives issues des Conseils des ministres, Conseils inter-ministériels et Coordinations SGG/SG, avec leur rencontre source.',
    sheets: ['PLAN'],
    icon: Landmark,
    accent: 'bg-success-bg text-success border-success',
  },
  {
    scope: 'recommandations',
    title: 'Recommandations MHA',
    description:
      'Recommandations COPIL (blocs par projet), CNGI, Réforme assainissement et Réforme institutionnelle — 4 onglets dédiés.',
    sheets: ['Suivi Recom Copil', 'Suivi Recom CNGI', "Réf sur l'ASS", 'Sui FeuilleR Ref Inst'],
    icon: ClipboardList,
    accent: 'bg-warning-bg text-warning border-warning',
  },
  {
    scope: 'activite',
    title: 'Réunions techniques',
    description: 'Suivi des réunions du MHA (date + thème).',
    sheets: ['Suivi Rtechnique'],
    icon: Activity,
    accent: 'bg-danger-bg text-danger border-danger',
  },
];

interface WipeResult {
  ok: boolean;
  totalDeleted: number;
  before: Record<string, number>;
  tables: string[];
}

export function BsExportView() {
  const [downloading, setDownloading] = useState<Scope | null>(null);
  // Rapport de suivi Word — '' = toutes les années (défaut : jamais vide)
  const [reportYear, setReportYear] = useState<string>('');
  const [generatingReport, setGeneratingReport] = useState(false);
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'admin';

  // Flow Vider la base
  const [wipeStep, setWipeStep] = useState<'idle' | 'backup' | 'confirm' | 'wiping' | 'done'>(
    'idle',
  );
  const [wipeConfirmation, setWipeConfirmation] = useState('');
  const [wipeSecretCode, setWipeSecretCode] = useState('');
  const [wipeResult, setWipeResult] = useState<WipeResult | null>(null);

  /** Fetch binaire authentifié + déclenchement du download navigateur. */
  const triggerDownload = async (url: string, fallbackName: string): Promise<string> => {
    const res = await fetch(url, {
      method: 'GET',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiClientError(res.status, 'EXPORT_ERROR', `Erreur HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') ?? '';
    const filename = cd.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
    return filename;
  };

  const downloadExport = (scope: Scope): Promise<string> =>
    triggerDownload(`${env.apiBaseUrl.replace(/\/$/, '')}/export?scope=${scope}`, `mha-export-${scope}.xlsx`);

  const handleExport = async (scope: Scope): Promise<void> => {
    setDownloading(scope);
    try {
      const filename = await downloadExport(scope);
      toast.success(`Téléchargement de ${filename}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Échec de l'export");
    } finally {
      setDownloading(null);
    }
  };

  const handleGenerateReport = async (): Promise<void> => {
    setGeneratingReport(true);
    try {
      const qs = reportYear ? `?annee=${reportYear}` : '';
      const filename = await triggerDownload(
        `${env.apiBaseUrl.replace(/\/$/, '')}/export/rapport-suivi${qs}`,
        'rapport-suivi-mha.docx',
      );
      toast.success(`Rapport généré : ${filename}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la génération du rapport');
    } finally {
      setGeneratingReport(false);
    }
  };

  const currentYear = new Date().getFullYear();
  const reportYears: number[] = [];
  for (let y = currentYear; y >= 2024; y--) reportYears.push(y);

  const startWipeFlow = async (): Promise<void> => {
    setWipeStep('backup');
    setWipeConfirmation('');
    setWipeResult(null);
    try {
      const filename = await downloadExport('all');
      toast.success(`Backup automatique : ${filename}`);
      setWipeStep('confirm');
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? `Backup échoué : ${err.message}`
          : 'Backup automatique échoué. Wipe annulé pour ta sécurité.',
      );
      setWipeStep('idle');
    }
  };

  const cancelWipe = (): void => {
    if (wipeStep === 'wiping') return;
    setWipeStep('idle');
    setWipeConfirmation('');
    setWipeSecretCode('');
    setWipeResult(null);
  };

  const handleConfirmWipe = async (): Promise<void> => {
    if (wipeConfirmation !== 'VIDER') return;
    if (!wipeSecretCode) return;
    setWipeStep('wiping');
    try {
      const res = await api.post<WipeResult>('/admin/wipe-database', {
        confirmation: 'VIDER',
        code: wipeSecretCode,
      });
      setWipeResult(res);
      setWipeStep('done');
      setWipeSecretCode('');
      toast.success(`Base vidée · ${res.totalDeleted} lignes supprimées`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec du wipe.');
      setWipeStep('confirm');
    }
  };

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-semibold text-fg leading-tight flex items-center gap-2.5">
        <FileSpreadsheet className="w-6 h-6 text-primary" strokeWidth={1.8} />
        Export & rapports
      </h1>
      <p className="text-sm text-fg-muted mt-1 mb-6">
        Télécharge tes données au format Excel (.xlsx). Chaque export contient les données à jour
        de la base, avec mise en forme professionnelle (en-têtes colorés, états surlignés, lignes
        figées).
      </p>

      <div className="grid gap-3 grid-cols-1 lg:grid-cols-2">
        {CARDS.map((c) => {
          const Icon = c.icon;
          const isLoading = downloading === c.scope;
          return (
            <div
              key={c.scope}
              className={cn(
                'bg-surface border rounded-xl p-5 flex flex-col',
                c.primary ? 'border-primary border-2' : 'border-border',
              )}
            >
              <div className="flex items-start gap-3 mb-3">
                <div
                  className={cn(
                    'w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0',
                    c.accent.split(' ').slice(0, 2).join(' '),
                  )}
                >
                  <Icon className="w-5 h-5" strokeWidth={1.8} />
                </div>
                <div className="flex-1">
                  <h2 className="text-base font-semibold text-fg leading-tight">
                    {c.title}
                    {c.primary && (
                      <span className="ml-2 text-[10.5px] uppercase tracking-wider bg-primary text-white px-1.5 py-0.5 rounded">
                        Tout
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-fg-muted mt-1 leading-relaxed">{c.description}</p>
                </div>
              </div>
              <div className="mb-4 text-xs text-fg-muted">
                <span className="font-semibold">Feuilles :</span>{' '}
                {c.sheets.map((s) => (
                  <span
                    key={s}
                    className="inline-block bg-muted px-2 py-0.5 rounded font-mono text-[10.5px] mr-1 mb-1"
                  >
                    {s}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleExport(c.scope)}
                disabled={isLoading || downloading !== null}
                className={cn(
                  'mt-auto btn',
                  c.primary ? 'btn-primary' : 'btn-secondary',
                  isLoading && 'opacity-70',
                )}
              >
                <Download className="w-4 h-4" />
                {isLoading ? 'Génération…' : 'Télécharger'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Rapport de suivi Word (.docx) */}
      <div className="mt-8 bg-surface border-2 border-info rounded-xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-info-bg text-info flex items-center justify-center flex-shrink-0">
            <FileText className="w-5 h-5" strokeWidth={1.8} />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-fg leading-tight">
              Rapport de suivi des directives
              <span className="ml-2 text-[10.5px] uppercase tracking-wider bg-info text-white px-1.5 py-0.5 rounded">
                Word
              </span>
            </h2>
            <p className="text-xs text-fg-muted mt-1 leading-relaxed">
              Génère un document Word (.docx) sur le modèle du rapport FOCUS : introduction, directives
              en cours / réalisées / en attente (tableaux + pourcentages calculés automatiquement) et
              recommandations. Le texte est pré-rempli et reste modifiable dans Word.
            </p>

            <div className="flex flex-wrap items-end gap-3 mt-4">
              <div>
                <label
                  htmlFor="report-year"
                  className="block text-[11px] uppercase tracking-wider text-fg-muted font-semibold mb-1"
                >
                  Période
                </label>
                <select
                  id="report-year"
                  value={reportYear}
                  onChange={(e) => setReportYear(e.target.value)}
                  disabled={generatingReport}
                  className="select w-52"
                >
                  <option value="">Toutes les années</option>
                  {reportYears.map((y) => (
                    <option key={y} value={String(y)}>
                      Année {y}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateReport()}
                disabled={generatingReport}
                className={cn('btn btn-primary', generatingReport && 'opacity-70')}
              >
                <Download className="w-4 h-4" />
                {generatingReport ? 'Génération…' : 'Générer le rapport'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 bg-primary-50 border-l-4 border-primary px-4 py-3 text-sm text-fg-2 rounded-r">
        <b className="text-primary-700">Format historique :</b> les exports respectent la structure
        d&apos;origine du BS MHA (en-tête PLAN à la ligne 5, blocs par projet COPIL, sections
        Attente/En cours/Exécuté). Le cycle <i>export → modifier → re-import</i> conserve la
        cohérence (codes uniques évitent les doublons).
      </div>

      {/* Zone dangereuse — admin uniquement */}
      {isAdmin && (
        <div className="mt-10 border-2 border-danger rounded-xl p-5 bg-danger-bg/30">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-danger-bg text-danger flex items-center justify-center flex-shrink-0">
              <ShieldAlert className="w-5 h-5" strokeWidth={1.8} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-danger leading-tight">
                Zone dangereuse · Administrateur
              </h2>
              <p className="text-xs text-fg-2 mt-1 leading-relaxed">
                Vider la base supprime <b>toutes</b> les directives, recommandations, réunions,
                missions et interpellations. Les utilisateurs et référentiels sont préservés. Un
                export complet sera <b>automatiquement téléchargé</b> avant le wipe pour servir de
                backup.
              </p>
              <button
                type="button"
                onClick={() => void startWipeFlow()}
                disabled={wipeStep !== 'idle'}
                className="mt-3 btn bg-danger text-white hover:bg-danger/90 disabled:opacity-60"
              >
                <Trash2 className="w-4 h-4" />
                {wipeStep === 'backup'
                  ? 'Backup en cours…'
                  : wipeStep === 'idle'
                    ? 'Vider la base (avec backup auto)'
                    : 'Wipe en cours…'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmation wipe */}
      {(wipeStep === 'confirm' || wipeStep === 'wiping') && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={cancelWipe}
        >
          <div
            className="bg-surface rounded-xl border-2 border-danger w-full max-w-lg shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between px-5 py-4 border-b border-border bg-danger-bg/40">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-danger text-white flex items-center justify-center flex-shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-danger">Confirmer le vidage</h2>
                  <p className="text-xs text-fg-2 mt-1">
                    Action <b>irréversible</b>. Le backup vient d&apos;être téléchargé.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={cancelWipe}
                disabled={wipeStep === 'wiping'}
                className="p-1 text-fg-muted hover:text-fg rounded hover:bg-muted disabled:opacity-50"
                aria-label="Annuler"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <div className="bg-success-bg border-l-4 border-success px-3 py-2 text-xs text-fg-2 rounded-r flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0 mt-0.5" />
                <div>
                  <b>Backup téléchargé.</b> Vérifie que le fichier{' '}
                  <code className="font-mono">mha-export-all-*.xlsx</code> est bien sur ton disque
                  avant de continuer.
                </div>
              </div>
              <p className="text-sm text-fg-2">
                <b>Étape 1/2</b> — Tape{' '}
                <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-danger font-bold">
                  VIDER
                </code>{' '}
                dans le champ ci-dessous :
              </p>
              <input
                type="text"
                value={wipeConfirmation}
                onChange={(e) => setWipeConfirmation(e.target.value)}
                disabled={wipeStep === 'wiping'}
                placeholder="VIDER"
                autoFocus
                className="w-full px-3 py-2 border-2 border-danger/50 rounded font-mono text-center text-lg focus:border-danger focus:outline-none disabled:opacity-50"
              />
              <p className="text-sm text-fg-2 mt-3">
                <b>Étape 2/2</b> — Entre le <b>code de sécurité administrateur</b> :
              </p>
              <input
                type="password"
                value={wipeSecretCode}
                onChange={(e) => setWipeSecretCode(e.target.value)}
                disabled={wipeStep === 'wiping' || wipeConfirmation !== 'VIDER'}
                placeholder="••••••••••"
                autoComplete="off"
                className="w-full px-3 py-2 border-2 border-danger/50 rounded font-mono text-center text-lg focus:border-danger focus:outline-none disabled:opacity-50 disabled:bg-muted"
              />
              <p className="text-[11px] text-fg-muted italic">
                Le code est connu uniquement de votre administrateur référent. Il est validé
                côté serveur (hash SHA-256 en temps constant).
              </p>
              <ul className="text-xs text-fg-muted space-y-1 mt-3 pt-3 border-t border-border">
                <li>• Directives + rencontres seront supprimées</li>
                <li>• Toutes les recommandations matrices seront supprimées</li>
                <li>• Réunions techniques + missions terrain + interpellations seront supprimées</li>
                <li>
                  • <b>Préservés :</b> utilisateurs, référentiels, directions, députés, sessions
                </li>
              </ul>
            </div>
            <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={cancelWipe}
                disabled={wipeStep === 'wiping'}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn bg-danger text-white hover:bg-danger/90 disabled:opacity-50"
                onClick={() => void handleConfirmWipe()}
                disabled={
                  wipeConfirmation !== 'VIDER' ||
                  !wipeSecretCode ||
                  wipeStep === 'wiping'
                }
              >
                <Trash2 className="w-4 h-4" />
                {wipeStep === 'wiping' ? 'Suppression…' : 'Confirmer le vidage'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de succès post-wipe */}
      {wipeStep === 'done' && wipeResult && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={cancelWipe}
        >
          <div
            className="bg-surface rounded-xl border border-success w-full max-w-lg shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 px-5 py-4 border-b border-border">
              <div className="w-10 h-10 rounded-full bg-success text-white flex items-center justify-center flex-shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h2 className="text-base font-semibold text-success">Base vidée avec succès</h2>
                <p className="text-xs text-fg-muted mt-1">
                  {wipeResult.totalDeleted} ligne{wipeResult.totalDeleted > 1 ? 's' : ''} supprimée
                  {wipeResult.totalDeleted > 1 ? 's' : ''} au total.
                </p>
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {Object.entries(wipeResult.before)
                  .filter(([, n]) => n > 0)
                  .map(([table, n]) => (
                    <div
                      key={table}
                      className="flex justify-between bg-muted px-2.5 py-1.5 rounded"
                    >
                      <span className="font-mono text-fg-muted">{table}</span>
                      <span className="font-bold tabular-nums">{n}</span>
                    </div>
                  ))}
              </div>
            </div>
            <div className="px-5 py-3 border-t border-border flex justify-end">
              <button type="button" className="btn btn-primary" onClick={cancelWipe}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
