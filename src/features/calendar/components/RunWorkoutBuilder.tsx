import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { theme as staticTheme, useTheme } from '../../../core/theme';
import { glassSurface, glassCard } from '../../../core/glass';
import * as Haptics from 'expo-haptics';
import uuid from 'react-native-uuid';
import { useAuthStore } from '../../../store/authStore';
import { useCoachStore, useCurrentTeam } from '../../../store/coach/coachStore';
import { workoutService } from '../../../services/workoutService';
import { RestTimePickerModal } from './RestTimePickerModal';
import { MultiTargetSelectorModal, MultiTarget } from '../../../shared/components/MultiTargetSelectorModal';
import { FeedbackHost } from '../../../shared/feedback/FeedbackHost';
import { appAlert, toast, confirmAsync } from '../../../shared/feedback/appAlert';
import { PressableScale } from '../../../shared/components/PressableScale';
import { IconButton } from '../../../shared/components/IconButton';
import { SegmentedControl } from '../../../shared/components/SegmentedControl';
import { EmptyState } from '../../../shared/components/EmptyState';
import { RunStrip, RunStripMini } from './RunStrip';
import {
  MAX_PATTERN_SERIES,
  RunShape,
  applyRunShape,
  detectRunShape,
  distinctDistances,
  formatRunPatternInput,
  formatRunPatternLabel,
  parseRunPattern,
} from '../runPattern';
import { Input } from '../../../shared/components/Input';
import { Button } from '../../../shared/components/Button';
import { TimeField, useSessionTime } from './TimeField';

const BLUE = staticTheme.colors.sprintyBlue;
const BLUE_TINT = 'rgba(0, 105, 232, 0.1)';
const RED_TINT = 'rgba(239, 68, 68, 0.1)';
const ON_BLUE = '#FFFFFF';

export interface RunWorkoutBuilderProps {
  visible: boolean;
  date: Date;
  onClose: () => void;
  onSave: () => void;
  initialWorkout?: any;
}

export interface ExerciseTarget {
  type: 'all' | 'subgroup' | 'athlete';
  id?: string | null;
  name?: string;
}

export interface RunItem {
  id: string;
  distance: number;
  intensity: number; // 5% to 100%
}

export interface RunBlockItem {
  id: string;
  name: string;
  mode: 'identical' | 'varied';
  distance: number; // Used in identical mode
  repsCount: number; // Used in identical mode
  intensity: number; // Used in identical mode
  runs: RunItem[]; // Used in varied mode
  restReps: number; // in seconds
  restBlock: number; // in seconds
  targets: { subgroups: string[]; athletes: string[] };
  /** Time goal per run, in seconds (identical blocks only) */
  targetTime?: number;
  /** The runs are repeated this many times (1 or missing = no series) */
  series?: number;
  /** Rest between two series, in seconds */
  restSeries?: number;
}

/** The runs of one series of a block (identical blocks are expanded). */
const blockRuns = (blk: RunBlockItem): RunItem[] =>
  blk.mode === 'varied' && blk.runs && blk.runs.length > 0
    ? blk.runs
    : Array.from({ length: Math.max(1, blk.repsCount) }, (_, i) => ({
        id: `${blk.id}_r${i}`,
        distance: blk.distance,
        intensity: blk.intensity,
      }));

export interface WorkoutTemplateItem {
  id: string;
  name: string;
  surface: 'piste' | 'cote';
  equipment: 'pointes' | 'baskets';
  description?: string;
  blocks: RunBlockItem[];
  created_at?: string;
}

const STORAGE_RUN_SURFACE_KEY = '@sprintflow_run_last_surface';
const STORAGE_RUN_EQUIPMENT_KEY = '@sprintflow_run_last_equipment';
const STORAGE_RUN_DISTANCE_KEY = '@sprintflow_run_last_distance';
const STORAGE_RUN_REPS_KEY = '@sprintflow_run_last_reps';
const STORAGE_RUN_INTENSITY_KEY = '@sprintflow_run_last_intensity';
const STORAGE_RUN_REST_REPS_KEY = '@sprintflow_run_last_rest_reps';
const STORAGE_RUN_REST_BLOCK_KEY = '@sprintflow_run_last_rest_block';
const STORAGE_RUN_FAVORITES_KEY = '@sprintflow_run_favorites_cache';
const MAX_RUN_DISTANCE_M = 10_000;
const MAX_RUN_REPS = 50;

export const RunWorkoutBuilder: React.FC<RunWorkoutBuilderProps> = ({
  visible,
  date,
  onClose,
  onSave,
  initialWorkout,
}) => {
  const sessionTime = useSessionTime(visible, initialWorkout);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const safeTop = Platform.OS === 'android'
    ? Math.max(insets.top, StatusBar.currentHeight || 24) + 8
    : (insets.top > 0 ? insets.top + 6 : 16);

  const { user } = useAuthStore();
  const { teams, subgroups, teamMembers, fetchTeams, fetchTeamMembers, fetchSubgroups } = useCoachStore();
  const currentTeam = useCurrentTeam();
  const ensureTeamLoaded = useCoachStore((st) => st.ensureTeamLoaded);

  // Session Target
  const [targetType, setTargetType] = useState<'team' | 'subgroup' | 'athlete'>('team');
  const [selectedSubgroupId, setSelectedSubgroupId] = useState<string | null>(null);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string | null>(null);

  // Surface & Equipment
  const [surface, setSurface] = useState<'piste' | 'cote'>('piste');
  const [equipment, setEquipment] = useState<'pointes' | 'baskets'>('pointes');

  // Session Notes
  const [sessionNotes, setSessionNotes] = useState('');

  // Blocks list
  const [blocks, setBlocks] = useState<RunBlockItem[]>([]);

  // Add / Edit Block Sheet
  const [isBlockSheetVisible, setIsBlockSheetVisible] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);

  // Block Form State
  const [blockName, setBlockName] = useState('');
  const [manualDistanceText, setManualDistanceText] = useState('120');
  const [repsCount, setRepsCount] = useState<number>(3);
  const [intensity, setIntensity] = useState<number>(95);
  const [targetTimeText, setTargetTimeText] = useState('');
  const [variedRuns, setVariedRuns] = useState<RunItem[]>([
    { id: '1', distance: 120, intensity: 95 },
    { id: '2', distance: 150, intensity: 95 },
    { id: '3', distance: 120, intensity: 95 },
  ]);
  const [restReps, setRestReps] = useState<number>(180);
  const [restBlock, setRestBlock] = useState<number>(360);
  const [seriesCount, setSeriesCount] = useState(1);
  const [restSeries, setRestSeries] = useState<number>(360);
  const [isRestSeriesPickerVisible, setIsRestSeriesPickerVisible] = useState(false);
  // Express field (« 150-200-150 ») and the run being edited on the strip
  const [expressText, setExpressText] = useState('');
  const [expressError, setExpressError] = useState<string | null>(null);
  const expressSelection = useRef({ start: 0, end: 0 });
  const [selectedRunIdx, setSelectedRunIdx] = useState<number | null>(null);
  const [selectedDistanceText, setSelectedDistanceText] = useState('');

  // Target override per block
  const [blockTargets, setBlockTargets] = useState<{ subgroups: string[], athletes: string[] }>({ subgroups: [], athletes: [] });
  const [isMultiTargetModalVisible, setIsMultiTargetModalVisible] = useState(false);

  // Rest Picker Modals
  const [isRestRepsPickerVisible, setIsRestRepsPickerVisible] = useState(false);
  const [isRestBlockPickerVisible, setIsRestBlockPickerVisible] = useState(false);

  // Séances Types Modal
  const [isTemplatesModalVisible, setIsTemplatesModalVisible] = useState(false);
  const [templatesTab, setTemplatesTab] = useState<'favorites' | 'recents'>('favorites');
  const [favoriteTemplates, setFavoriteTemplates] = useState<WorkoutTemplateItem[]>([]);
  const [recentWorkouts, setRecentWorkouts] = useState<any[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);

  // Save Favorite Modal
  const [isSaveFavoriteModalVisible, setIsSaveFavoriteModalVisible] = useState(false);
  const [favoriteTitleInput, setFavoriteTitleInput] = useState('');
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline validation messages (instead of popups)
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [favoriteTitleError, setFavoriteTitleError] = useState<string | null>(null);

  // Any change to the blocks makes the previous save notice obsolete
  useEffect(() => {
    setSaveNotice(null);
  }, [blocks]);

  // Approved athletes
  const approvedMembers = useMemo(() => {
    return teamMembers.filter((m) => m.status === 'approved' && (!currentTeam || m.team_id === currentTeam.id));
  }, [teamMembers, currentTeam?.id]);

  // Load memory
  const loadRunMemory = async () => {
    try {
      const [savedSurface, savedEquip, savedDist, savedReps, savedInt, savedRestReps, savedRestBlk] =
        await Promise.all([
          AsyncStorage.getItem(STORAGE_RUN_SURFACE_KEY),
          AsyncStorage.getItem(STORAGE_RUN_EQUIPMENT_KEY),
          AsyncStorage.getItem(STORAGE_RUN_DISTANCE_KEY),
          AsyncStorage.getItem(STORAGE_RUN_REPS_KEY),
          AsyncStorage.getItem(STORAGE_RUN_INTENSITY_KEY),
          AsyncStorage.getItem(STORAGE_RUN_REST_REPS_KEY),
          AsyncStorage.getItem(STORAGE_RUN_REST_BLOCK_KEY),
        ]);

      if (savedSurface === 'cote' || savedSurface === 'piste') setSurface(savedSurface);
      if (savedEquip === 'baskets' || savedEquip === 'pointes') setEquipment(savedEquip);
      if (savedDist) setManualDistanceText(savedDist);
      if (savedReps) setRepsCount(Math.max(1, parseInt(savedReps, 10) || 3));
      if (savedInt) setIntensity(Math.min(100, Math.max(5, parseInt(savedInt, 10) || 95)));
      if (savedRestReps) setRestReps(Math.max(10, parseInt(savedRestReps, 10) || 180));
      if (savedRestBlk) setRestBlock(Math.max(0, parseInt(savedRestBlk, 10) || 360));
    } catch (e) {
      console.warn('Error loading run memory:', e);
    }
  };

  // Convert raw block from DB into RunBlockItem
  const parseRawBlock = (blk: any, idx: number): RunBlockItem => {
    const exercises = blk.exercises || [];
    const firstEx = exercises[0] || {};
    const allSets = firstEx.sets || [];
    // Series are saved expanded: keep one series, the count and its rest come from the block
    const rawSeries = Number(blk.series);
    const series =
      Number.isInteger(rawSeries) && rawSeries > 1 && allSets.length % rawSeries === 0 ? rawSeries : 1;
    const sets = series > 1 ? allSets.slice(0, allSets.length / series) : allSets;
    const seriesFields =
      series > 1
        ? { series, restSeries: sets[sets.length - 1]?.restSeconds ?? blk.restSeries ?? 360 }
        : {};

    // Check if distances in sets differ
    const distances = sets.map((s: any) => s.distance || 100);
    const intensities = sets.map((s: any) => s.intensity ?? 95);
    const isVaried =
      distances.length > 1 &&
      (distances.some((d: number) => d !== distances[0]) || intensities.some((i: number) => i !== intensities[0]));

    if (isVaried) {
      const runs: RunItem[] = sets.map((s: any) => ({
        id: s.id || String(uuid.v4()),
        distance: s.distance || 100,
        intensity: s.intensity ?? 95,
      }));
      return {
        id: blk.id || String(uuid.v4()),
        name: blk.name || `Bloc ${idx + 1}`,
        mode: 'varied',
        distance: runs[0]?.distance || 100,
        repsCount: runs.length,
        intensity: runs[0]?.intensity ?? 95,
        runs,
        restReps: sets[0]?.restSeconds ?? 180,
        restBlock: blk.restAfterBlock ?? 360,
        targets: firstEx.targets || { subgroups: [], athletes: [] },
        ...seriesFields,
      };
    } else {
      const firstSet = sets[0] || {};
      const dist = firstSet.distance || 100;
      const reps = sets.length || 3;
      const intens = firstSet.intensity ?? 95;
      return {
        id: blk.id || String(uuid.v4()),
        name: blk.name || `Bloc ${idx + 1}`,
        mode: 'identical',
        distance: dist,
        repsCount: reps,
        intensity: intens,
        runs: [],
        restReps: firstSet.restSeconds ?? 180,
        restBlock: blk.restAfterBlock ?? 360,
        targetTime: typeof firstSet.target_time_s === 'number' ? firstSet.target_time_s : undefined,
        targets: firstEx.targets || { subgroups: [], athletes: [] },
        ...seriesFields,
      };
    }
  };

  // Initialize on modal open
  useEffect(() => {
    if (visible) {
      loadRunMemory();

      if (initialWorkout) {
        const desc = initialWorkout.description || '';
        setSessionNotes(desc);

        const typeSeance = (initialWorkout.type_seance || '').toLowerCase();
        if (typeSeance.includes('côte') || typeSeance.includes('cote')) {
          setSurface('cote');
        } else {
          setSurface('piste');
        }

        if (initialWorkout.measures?.equipment) {
          setEquipment(initialWorkout.measures.equipment);
        } else if (desc.toLowerCase().includes('basket')) {
          setEquipment('baskets');
        } else if (desc.toLowerCase().includes('pointe')) {
          setEquipment('pointes');
        }

        if (initialWorkout.measures?.surface) {
          setSurface(initialWorkout.measures.surface);
        }

        if (initialWorkout.subgroup_id) {
          setTargetType('subgroup');
          setSelectedSubgroupId(initialWorkout.subgroup_id);
        } else if (initialWorkout.athlete_id && !initialWorkout.group_assignment_id) {
          setTargetType('athlete');
          setSelectedAthleteId(initialWorkout.athlete_id);
        } else {
          setTargetType('team');
        }

        if (initialWorkout.blocks && Array.isArray(initialWorkout.blocks) && initialWorkout.blocks.length > 0) {
          setBlocks(initialWorkout.blocks.map(parseRawBlock));
        } else if (initialWorkout.exercises && Array.isArray(initialWorkout.exercises)) {
          const fakeBlock = {
            id: String(uuid.v4()),
            name: 'Corps de séance',
            exercises: initialWorkout.exercises,
          };
          setBlocks([parseRawBlock(fakeBlock, 0)]);
        }
      } else {
        setSessionNotes('');
        setBlocks([]);
        setTargetType('team');
        setSelectedSubgroupId(null);
        setSelectedAthleteId(null);
      }
    }
  }, [visible, initialWorkout]);

  // Ensure subgroups and members are loaded
  useEffect(() => {
    if (visible && teams.length > 0) {
      const activeTeamId = currentTeam!.id;
      ensureTeamLoaded(activeTeamId);
    }
  }, [visible, currentTeam?.id]);

  // Reset form when modal closes
  useEffect(() => {
    if (!visible) {
      setBlocks([]);
      setEditingBlockId(null);
    }
  }, [visible]);

  // Format helpers
  const formatRestDisplay = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0 && secs > 0) return `${mins}m${secs}`;
    if (mins > 0) return `${mins} min`;
    return `${secs}s`;
  };

  /** « 3′ », « 1′30 », « 45″ » for the strip */
  const formatRestShort = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const sec = seconds % 60;
    if (m === 0) return `${sec}″`;
    return sec ? `${m}′${String(sec).padStart(2, '0')}` : `${m}′`;
  };

  const getBlockSummary = (blk: RunBlockItem) => {
    const runs = blockRuns(blk);
    const series = blk.series ?? 1;
    const intensities = new Set(runs.map((r) => r.intensity));
    const parts = [
      formatRunPatternLabel(runs.map((r) => r.distance), series),
      intensities.size === 1 ? `${runs[0]?.intensity ?? blk.intensity} %` : 'intensité variable',
    ];
    if (runs.length > 1) parts.push(`récup ${formatRestDisplay(blk.restReps)}`);
    if (series > 1) parts.push(`entre séries ${formatRestDisplay(blk.restSeries ?? blk.restBlock)}`);
    return parts.join(' · ');
  };

  const getTargetsLabel = (targets?: { subgroups: string[]; athletes: string[] }) => {
    if (!targets) return null;
    const names: string[] = [];
    
    // Subgroups
    targets.subgroups?.forEach((id) => {
      const sg = subgroups.find((s) => s.id === id);
      if (sg?.name) names.push(sg.name);
    });

    // Athletes
    targets.athletes?.forEach((id) => {
      const mem = teamMembers.find((m) => m.user_id === id);
      if (mem?.profile?.first_name) {
        names.push(mem.profile.first_name);
      } else if (mem?.profile?.full_name) {
        names.push(mem.profile.full_name.split(' ')[0]);
      }
    });

    if (names.length === 0) return null;
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]}, ${names[1]}`;
    return `${names[0]} +${names.length - 1}`;
  };

  // ---- Block sheet: one list of runs for a series, written as a pattern, drawn as a strip ----
  const rebuildRuns = (distances: number[], prev: RunItem[]): RunItem[] =>
    distances.map((d, i) => ({
      id: prev[i]?.id ?? String(uuid.v4()),
      distance: d,
      intensity: prev[i]?.intensity ?? prev[prev.length - 1]?.intensity ?? intensity,
    }));

  /** Sets the runs (and series) and writes them back in the express field. */
  const commitRuns = (runs: RunItem[], series: number = seriesCount) => {
    setVariedRuns(runs);
    setSeriesCount(series);
    setExpressText(formatRunPatternInput(runs.map((r) => r.distance), series));
    setExpressError(null);
  };

  const patternLimits = { maxDistance: MAX_RUN_DISTANCE_M, maxRuns: MAX_RUN_REPS };

  const handleExpressChange = (text: string) => {
    setExpressText(text);
    setSelectedRunIdx(null);
    if (!text.trim()) {
      setExpressError(null);
      return;
    }
    const parsed = parseRunPattern(text, patternLimits);
    if (!parsed) {
      setExpressError(`Écris par exemple 150-200-150, 3x150 ou 2x(3x150). Jusqu’à ${MAX_RUN_REPS} courses de ${MAX_RUN_DISTANCE_M.toLocaleString('fr-FR')} m maximum.`);
      return;
    }
    setExpressError(null);
    setVariedRuns((prev) => rebuildRuns(parsed.runs, prev));
    setSeriesCount(parsed.series);
  };

  /** Keys the phone's number pad lacks on both Android and iOS: inserted where the cursor is. */
  const insertInExpress = (symbol: string) => {
    const { start, end } = expressSelection.current;
    const from = Math.min(start, expressText.length);
    const to = Math.min(Math.max(end, from), expressText.length);
    const next = expressText.slice(0, from) + symbol + expressText.slice(to);
    expressSelection.current = { start: from + symbol.length, end: from + symbol.length };
    handleExpressChange(next);
  };

  const handleApplyShape = (shape: RunShape) => {
    const distances = variedRuns.map((r) => r.distance);
    if (shape !== 'identical' && distinctDistances(distances) < 2) {
      toast('info', 'Il faut au moins deux distances', 'Écris par exemple 150-200 puis choisis la forme.');
      return;
    }
    const next = applyRunShape(distances, shape);
    if (next.length * seriesCount > MAX_RUN_REPS) {
      toast('warning', `Un bloc ne peut pas dépasser ${MAX_RUN_REPS} courses.`);
      return;
    }
    setSelectedRunIdx(null);
    commitRuns(rebuildRuns(next, variedRuns));
  };

  const handleChangeSeries = (delta: number) => {
    const next = Math.min(MAX_PATTERN_SERIES, Math.max(1, seriesCount + delta));
    if (next * variedRuns.length > MAX_RUN_REPS) {
      toast('warning', `Un bloc ne peut pas dépasser ${MAX_RUN_REPS} courses.`);
      return;
    }
    commitRuns(variedRuns, next);
  };

  /** Same intensity for every run of the block. */
  const blockIntensity = variedRuns.every((r) => r.intensity === variedRuns[0]?.intensity)
    ? variedRuns[0]?.intensity ?? intensity
    : null;
  const allSameDistance = variedRuns.every((r) => r.distance === variedRuns[0]?.distance);
  const currentShape = variedRuns.length > 1 ? detectRunShape(variedRuns.map((r) => r.distance)) : null;
  const handleChangeAllIntensity = (delta: number) => {
    const base = blockIntensity ?? variedRuns[0]?.intensity ?? intensity;
    const next = Math.min(100, Math.max(5, base + delta));
    setIntensity(next);
    setVariedRuns((prev) => prev.map((r) => ({ ...r, intensity: next })));
  };

  const handleSelectRun = (idx: number) => {
    if (selectedRunIdx === idx) {
      setSelectedRunIdx(null);
      return;
    }
    setSelectedRunIdx(idx);
    setSelectedDistanceText(String(variedRuns[idx]?.distance ?? ''));
  };

  const handleSelectedDistanceChange = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '').slice(0, 5);
    setSelectedDistanceText(clean);
    const d = parseInt(clean, 10);
    if (selectedRunIdx === null || !Number.isInteger(d) || d < 1 || d > MAX_RUN_DISTANCE_M) return;
    commitRuns(variedRuns.map((r, i) => (i === selectedRunIdx ? { ...r, distance: d } : r)));
  };

  const handleSelectedIntensity = (delta: number) => {
    if (selectedRunIdx === null) return;
    setVariedRuns((prev) =>
      prev.map((r, i) => (i === selectedRunIdx ? { ...r, intensity: Math.min(100, Math.max(5, r.intensity + delta)) } : r))
    );
  };

  // Open Add Sheet: starts from the last block the coach made (distance × reps)
  const handleOpenAddSheet = () => {
    setTargetTimeText('');
    setEditingBlockId(null);
    setBlockName(`Bloc ${blocks.length + 1}`);
    setBlockTargets({ subgroups: [], athletes: [] });
    setSelectedRunIdx(null);
    const dist = parseInt(manualDistanceText, 10);
    const safeDist = Number.isInteger(dist) && dist >= 1 && dist <= MAX_RUN_DISTANCE_M ? dist : 120;
    const reps = Math.min(MAX_RUN_REPS, Math.max(1, repsCount));
    setRestSeries(restBlock);
    commitRuns(
      Array.from({ length: reps }, () => ({ id: String(uuid.v4()), distance: safeDist, intensity })),
      1
    );
    setIsBlockSheetVisible(true);
  };

  // Open Edit Sheet
  const handleStartEdit = (block: RunBlockItem) => {
    setEditingBlockId(block.id);
    setBlockName(block.name);
    setTargetTimeText(block.targetTime ? String(block.targetTime).replace('.', ',') : '');
    setSelectedRunIdx(null);
    setRestReps(block.restReps);
    setRestBlock(block.restBlock);
    setRestSeries(block.restSeries ?? block.restBlock);
    commitRuns(
      blockRuns(block).map((r) => ({ ...r, id: String(uuid.v4()) })),
      Math.max(1, block.series ?? 1)
    );
    setBlockTargets(block.targets || { subgroups: [], athletes: [] });
    setIsBlockSheetVisible(true);
  };

  const handleRemoveBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleAddRunToBlock = () => {
    if ((variedRuns.length + 1) * seriesCount > MAX_RUN_REPS) {
      toast('warning', `Un bloc ne peut pas dépasser ${MAX_RUN_REPS} courses.`);
      return;
    }
    const lastRun = variedRuns[variedRuns.length - 1];
    commitRuns([
      ...variedRuns,
      { id: String(uuid.v4()), distance: lastRun ? lastRun.distance : 120, intensity: lastRun ? lastRun.intensity : intensity },
    ]);
  };

  const handleRemoveRunFromBlock = (idx: number) => {
    if (variedRuns.length <= 1) {
      toast('warning', 'Un bloc doit comporter au moins une course.');
      return;
    }
    setSelectedRunIdx(null);
    commitRuns(variedRuns.filter((_, i) => i !== idx));
  };

  // Submit Block Sheet: saved as « identical » when every run is the same (keeps the time goal), « varied » otherwise
  const handleSaveBlockSheet = () => {
    if (expressError) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast('warning', 'Je n’ai pas compris les courses', 'Écris par exemple 150-200-150, 3x150 ou 2x(3x150).');
      return;
    }
    const runs = variedRuns;
    if (runs.length === 0) {
      toast('warning', 'Ajoute au moins une course à ce bloc.');
      return;
    }
    if (
      runs.length * seriesCount > MAX_RUN_REPS ||
      runs.some((r) => !Number.isInteger(r.distance) || r.distance < 1 || r.distance > MAX_RUN_DISTANCE_M)
    ) {
      toast('warning', `Choisis entre 1 et ${MAX_RUN_REPS} courses de 1 à ${MAX_RUN_DISTANCE_M.toLocaleString('fr-FR')} m.`);
      return;
    }

    const isIdentical = runs.every((r) => r.distance === runs[0].distance && r.intensity === runs[0].intensity);

    let parsedTarget: number | undefined;
    const rawTarget = targetTimeText.trim().replace(',', '.');
    if (isIdentical && rawTarget) {
      // 7.20 or 1:05.3
      const m = rawTarget.match(/^(\d+):(\d+(?:\.\d+)?)$/);
      const v = m ? parseInt(m[1], 10) * 60 + parseFloat(m[2]) : parseFloat(rawTarget);
      if (!Number.isFinite(v) || v <= 0 || v > 3600) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast('warning', 'Objectif chrono invalide', 'Écris-le comme 7,20 ou 1:05,3.');
        return;
      }
      parsedTarget = Math.round(v * 100) / 100;
    }

    const label = formatRunPatternLabel(runs.map((r) => r.distance), seriesCount);
    const shape = isIdentical
      ? { mode: 'identical' as const, distance: runs[0].distance, repsCount: runs.length, intensity: runs[0].intensity, runs: [], targetTime: parsedTarget }
      : { mode: 'varied' as const, distance: runs[0].distance, repsCount: runs.length, intensity: runs[0].intensity, runs: runs.map((r) => ({ ...r })), targetTime: undefined };
    const fields = {
      name: blockName.trim() || label,
      ...shape,
      restReps,
      restBlock,
      targets: blockTargets,
      series: seriesCount > 1 ? seriesCount : undefined,
      restSeries: seriesCount > 1 ? restSeries : undefined,
    };

    if (editingBlockId) {
      setBlocks((prev) => prev.map((b) => (b.id === editingBlockId ? { ...b, ...fields } : b)));
    } else {
      setBlocks((prev) => [...prev, { id: String(uuid.v4()), ...fields }]);
    }

    // Remember the block for the next one
    if (isIdentical) {
      AsyncStorage.setItem(STORAGE_RUN_DISTANCE_KEY, String(runs[0].distance));
      AsyncStorage.setItem(STORAGE_RUN_REPS_KEY, String(runs.length));
      AsyncStorage.setItem(STORAGE_RUN_INTENSITY_KEY, String(runs[0].intensity));
      setManualDistanceText(String(runs[0].distance));
      setRepsCount(runs.length);
    }
    AsyncStorage.setItem(STORAGE_RUN_REST_REPS_KEY, String(restReps));
    AsyncStorage.setItem(STORAGE_RUN_REST_BLOCK_KEY, String(restBlock));

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setIsBlockSheetVisible(false);
  };

  // Séances Types: Load Templates & Recents
  const loadTemplatesData = async () => {
    if (!user?.id) return;
    setIsLoadingTemplates(true);
    try {
      // 1. Favorites from Supabase + Cache
      const supaFavorites = await workoutService.fetchWorkoutTemplates(user.id, ['Piste', 'Côte']);
      if (supaFavorites && supaFavorites.length > 0) {
        const mapped: WorkoutTemplateItem[] = supaFavorites.map((t: any) => ({
          id: t.id,
          name: t.name,
          surface: t.measures?.surface || 'piste',
          equipment: t.measures?.equipment || 'pointes',
          description: t.description,
          blocks: (t.blocks || []).map(parseRawBlock),
          created_at: t.created_at,
        }));
        setFavoriteTemplates(mapped);
        AsyncStorage.setItem(STORAGE_RUN_FAVORITES_KEY, JSON.stringify(mapped));
      } else {
        const cached = await AsyncStorage.getItem(STORAGE_RUN_FAVORITES_KEY);
        if (cached) setFavoriteTemplates(JSON.parse(cached));
      }

      // 2. Recents (last 5 running workouts)
      const recents = await workoutService.fetchRecentWorkoutsForCoach(user.id, 5);
      setRecentWorkouts(recents || []);
    } catch (e) {
      console.warn('Error loading templates data:', e);
    } finally {
      setIsLoadingTemplates(false);
    }
  };

  const handleOpenTemplatesModal = () => {
    loadTemplatesData();
    setIsTemplatesModalVisible(true);
  };

  const handleApplyTemplate = (tpl: WorkoutTemplateItem | any, isRecent: boolean = false) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    if (isRecent) {
      const rawBlocks = tpl.blocks || [];
      const parsed = rawBlocks.map(parseRawBlock);
      setBlocks(parsed);

      const desc = tpl.description || '';
      setSessionNotes(desc.replace(/^\[.*?\]\s*/, '').trim());

      const s = tpl.measures?.surface || (tpl.type_seance?.toLowerCase().includes('côte') ? 'cote' : 'piste');
      const e = tpl.measures?.equipment || (desc.toLowerCase().includes('basket') ? 'baskets' : 'pointes');
      setSurface(s);
      setEquipment(e);
    } else {
      setBlocks(tpl.blocks || []);
      setSurface(tpl.surface || 'piste');
      setEquipment(tpl.equipment || 'pointes');
      if (tpl.description) setSessionNotes(tpl.description);
    }

    setIsTemplatesModalVisible(false);
  };

  const handleDeleteFavorite = async (tplId: string) => {
    const tplName = favoriteTemplates.find((t) => t.id === tplId)?.name;
    const confirmed = await confirmAsync({
      title: 'Supprimer cette séance type ?',
      message: tplName
        ? `« ${tplName} » sera retirée de tes favoris.`
        : 'Elle sera retirée de tes favoris.',
      confirmText: 'Supprimer',
      destructive: true,
      icon: 'trash-2',
    });
    if (!confirmed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await workoutService.deleteWorkoutTemplate(tplId);
      const updated = favoriteTemplates.filter((t) => t.id !== tplId);
      setFavoriteTemplates(updated);
      AsyncStorage.setItem(STORAGE_RUN_FAVORITES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Error deleting favorite template:', e);
      appAlert('Erreur', 'Impossible de supprimer cette séance type.');
    }
  };

  // Save Current Session as Favorite
  const handleOpenSaveFavoriteModal = () => {
    if (blocks.length === 0) {
      setSaveNotice('Ajoute au moins un bloc avant d’enregistrer la séance en favori.');
      return;
    }
    const defaultTitle = `Séance ${surface === 'cote' ? 'Côte' : 'Piste'} - ${blocks.length} bloc${blocks.length > 1 ? 's' : ''}`;
    setFavoriteTitleInput(defaultTitle);
    setFavoriteTitleError(null);
    setIsSaveFavoriteModalVisible(true);
  };

  const handleConfirmSaveFavorite = async () => {
    if (!user?.id) return;
    const cleanTitle = favoriteTitleInput.trim();
    if (!cleanTitle) {
      setFavoriteTitleError('Donne un nom à cette séance type.');
      return;
    }

    setIsSavingFavorite(true);
    try {
      const mappedBlocks = mapBlocksToPayload(blocks);
      const payload = {
        coach_id: user.id,
        name: cleanTitle,
        type_seance: surface === 'cote' ? 'Côte' : 'Piste',
        description: sessionNotes.trim() || undefined,
        blocks: mappedBlocks,
        measures: {
          surface,
          equipment,
        },
      };

      const saved = await workoutService.saveWorkoutTemplate(payload);
      const newTemplateItem: WorkoutTemplateItem = {
        id: saved?.[0]?.id || String(uuid.v4()),
        name: cleanTitle,
        surface,
        equipment,
        description: sessionNotes.trim(),
        blocks: [...blocks],
        created_at: new Date().toISOString(),
      };

      const updated = [newTemplateItem, ...favoriteTemplates];
      setFavoriteTemplates(updated);
      AsyncStorage.setItem(STORAGE_RUN_FAVORITES_KEY, JSON.stringify(updated));

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setIsSaveFavoriteModalVisible(false);
      toast('success', 'Séance ajoutée à tes séances types.');
    } catch (err) {
      console.error('Error saving favorite template:', err);
      appAlert('Erreur', 'Impossible d’enregistrer la séance type.');
    } finally {
      setIsSavingFavorite(false);
    }
  };

  // Mapping blocks to database payload
  const mapBlocksToPayload = (items: RunBlockItem[]) => {
    return items.map((blk, idx) => {
      const isLastBlock = idx === items.length - 1;
      const exerciseId = `${blk.id}_ex`;

      // One series of runs, repeated: the last run of a series rests « entre séries », the very last one « après le bloc »
      const runs = blockRuns(blk);
      const series = Math.max(1, blk.series ?? 1);
      const summaryName = formatRunPatternLabel(runs.map((r) => r.distance), series);
      const withTarget = blk.mode !== 'varied' && !!blk.targetTime;
      const sets: any[] = [];
      for (let sr = 0; sr < series; sr++) {
        runs.forEach((r, rIdx) => {
          const isLastOfSeries = rIdx === runs.length - 1;
          const isLast = isLastOfSeries && sr === series - 1;
          sets.push({
            id: `${blk.id}_set_${sets.length}`,
            distance: r.distance,
            intensity: r.intensity,
            ...(withTarget ? { target_time_s: blk.targetTime } : {}),
            restSeconds: isLast ? blk.restBlock : isLastOfSeries ? blk.restSeries ?? blk.restBlock : blk.restReps,
          });
        });
      }

      return {
        id: blk.id || (uuid.v4() as string),
        name: blk.name || `Bloc ${idx + 1} : ${summaryName}`,
        type: 'sprint',
        restAfterBlock: blk.restBlock,
        ...(series > 1 ? { series, restSeries: blk.restSeries ?? blk.restBlock } : {}),
        exercises: [
          {
            id: exerciseId,
            name: summaryName,
            targets: blk.targets,
            sets,
          },
        ],
      };
    });
  };

  // Main Save Workout to Supabase
  const handleSaveWorkout = async () => {
    if (!user?.id) return;
    if (blocks.length === 0) {
      setSaveNotice('Ajoute au moins un bloc de course avant d’enregistrer.');
      return;
    }

    setSaveNotice(null);
    setIsSubmitting(true);
    try {
      const activeTeamId = currentTeam?.id ?? null;
      const targetDateIso = sessionTime.applyTo(date, 12).toISOString();

      AsyncStorage.setItem(STORAGE_RUN_SURFACE_KEY, surface);
      AsyncStorage.setItem(STORAGE_RUN_EQUIPMENT_KEY, equipment);

      // We NO LONGER delete it here to preserve IDs and efforts!
      const oldGroupAssignmentId = initialWorkout?.group_assignment_id || undefined;
        const payloadsToUpdate: any[] = [];

        const surfaceLabel = surface === 'cote' ? 'Côte' : 'Piste';
        const equipmentLabel = equipment === 'pointes' ? 'Pointes' : 'Baskets';
        const finalDescription = sessionNotes.trim() || `Séance ${surfaceLabel} en ${equipmentLabel}`;
        const sessionTypeSeance = surface === 'cote' ? 'Côte' : 'Piste';

        if (!activeTeamId) {
          appAlert('Erreur', 'Aucune équipe trouvée.');
          setIsSubmitting(false);
          return;
        }

        if (approvedMembers.length === 0) {
          appAlert(
            'Aucun athlète',
            'Aucun athlète validé dans ton équipe pour recevoir cette séance.'
          );
          setIsSubmitting(false);
          return;
        }

        const sharedAssignmentId = uuid.v4() as string;

        // --- MASTER COPY FOR COACH ---
        const masterMappedBlocks = mapBlocksToPayload(blocks);
        const masterFlatExercises = masterMappedBlocks.flatMap((b) => b.exercises);
        payloadsToUpdate.push({
          type_seance: sessionTypeSeance,
          coach_id: user.id,
          team_id: activeTeamId,
          athlete_id: user.id, // Coach ID so the coach can always see the full session
          group_assignment_id: sharedAssignmentId,
          date_prevue: targetDateIso,
          description: finalDescription,
          exercises: masterFlatExercises,
          blocks: masterMappedBlocks,
          measures: {
            surface,
            equipment,
            is_master: true,
          },
          status: 'pending',
        });

        for (const member of approvedMembers) {
          const athleteFilteredBlocks = blocks.filter((blk) => {
            const t = blk.targets;
            if (!t || (t.subgroups.length === 0 && t.athletes.length === 0)) return true;
            if (t.subgroups.includes(member.subgroup_id || '')) return true;
            if (t.athletes.includes(member.user_id)) return true;
            return false;
          });

          if (athleteFilteredBlocks.length > 0) {
            const mappedBlocks = mapBlocksToPayload(athleteFilteredBlocks);
            const flatExercises = mappedBlocks.flatMap((b) => b.exercises);

            payloadsToUpdate.push({
              type_seance: sessionTypeSeance,
              coach_id: user.id,
              team_id: activeTeamId,
              athlete_id: member.user_id,
              group_assignment_id: sharedAssignmentId,
              date_prevue: targetDateIso,
              description: finalDescription,
              exercises: flatExercises,
              blocks: mappedBlocks,
              measures: {
                surface,
                equipment,
              },
              status: 'pending',
            });
          }
        }

        if (payloadsToUpdate.length === 0) {
          setSaveNotice('Aucun athlète ne correspond aux cibles choisies pour tes blocs.');
          setIsSubmitting(false);
          return;
        }

        payloadsToUpdate.forEach((p: any) => {
        p.measures = { ...(p.measures || {}), ...sessionTime.flag() };
      });
      await workoutService.smartUpdateWorkouts(oldGroupAssignmentId, payloadsToUpdate, initialWorkout?.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast('success', initialWorkout ? 'Séance mise à jour.' : 'Séance enregistrée.');
      onSave();
      onClose();
    } catch (err: any) {
      console.error('Error saving running workout:', err);
      appAlert('Erreur', err?.message || 'Impossible d’enregistrer la séance.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render helpers (plain functions, not components, so nothing remounts)
  // ---------------------------------------------------------------------------

  const renderSheetHeader = (opts: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    actionLabel?: string;
    onAction?: () => void;
    loading?: boolean;
    dimmed?: boolean;
  }) => (
    <View style={[styles.sheetHeader, { paddingTop: safeTop }]}>
      <IconButton icon="x" onPress={opts.onClose} accessibilityLabel="Fermer" />
      <View style={styles.sheetHeaderTitles}>
        <Text style={styles.sheetHeaderTitle} numberOfLines={1}>
          {opts.title}
        </Text>
        {opts.subtitle ? (
          <Text style={styles.sheetHeaderSubtitle} numberOfLines={1}>
            {opts.subtitle}
          </Text>
        ) : null}
      </View>
      {opts.actionLabel && opts.onAction ? (
        <PressableScale
          haptic="light"
          onPress={opts.onAction}
          disabled={opts.loading}
          hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={opts.actionLabel}
          style={[styles.headerPill, opts.dimmed && styles.headerPillDimmed]}
        >
          {opts.loading ? (
            <ActivityIndicator size="small" color={ON_BLUE} />
          ) : (
            <Text style={styles.headerPillText}>{opts.actionLabel}</Text>
          )}
        </PressableScale>
      ) : (
        <View style={styles.headerSpacer} />
      )}
    </View>
  );

  const renderNotice = (message: string) => (
    <View style={styles.notice} accessibilityRole="alert">
      <Feather name="alert-circle" size={16} color={theme.colors.error} />
      <Text style={styles.noticeText}>{message}</Text>
    </View>
  );

  const renderStepper = (value: string, label: string, onMinus: () => void, onPlus: () => void) => (
    <View style={styles.stepperBox}>
      <PressableScale
        haptic="selection"
        onPress={onMinus}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Diminuer ${label}`}
        style={styles.stepperBtn}
      >
        <Feather name="minus" size={16} color={theme.colors.text} />
      </PressableScale>
      <Text style={styles.stepperValueText}>{value}</Text>
      <PressableScale
        haptic="selection"
        onPress={onPlus}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Augmenter ${label}`}
        style={styles.stepperBtn}
      >
        <Feather name="plus" size={16} color={theme.colors.text} />
      </PressableScale>
    </View>
  );

  const renderTemplateCard = (opts: {
    key: string;
    title: string;
    surfaceVal: string;
    equipVal: string;
    blocksCount: number;
    lines: string[];
    onApply: () => void;
    onDelete?: () => void;
  }) => (
    <View key={opts.key} style={styles.templateCard}>
      <View style={styles.templateCardHeader}>
        <Text style={styles.templateCardTitle} numberOfLines={2}>
          {opts.title}
        </Text>
        {opts.onDelete && (
          <IconButton
            icon="trash-2"
            tone="danger"
            size={34}
            onPress={opts.onDelete}
            accessibilityLabel={`Supprimer ${opts.title}`}
          />
        )}
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaPill}>
          <Feather name="map-pin" size={11} color={BLUE} />
          <Text style={styles.metaPillText}>{opts.surfaceVal === 'cote' ? 'Côte' : 'Piste'}</Text>
        </View>
        <View style={styles.metaPill}>
          <Text style={styles.metaPillText}>{opts.equipVal === 'pointes' ? 'Pointes' : 'Baskets'}</Text>
        </View>
        <View style={[styles.metaPill, styles.metaPillNeutral]}>
          <Text style={[styles.metaPillText, styles.metaPillTextNeutral]}>
            {opts.blocksCount} bloc{opts.blocksCount > 1 ? 's' : ''}
          </Text>
        </View>
      </View>

      {opts.lines.length > 0 && (
        <View style={styles.templateBlocksPreview}>
          {opts.lines.map((line, idx) => (
            <View key={idx} style={styles.previewLine}>
              <View style={styles.previewDot} />
              <Text style={styles.previewLineText} numberOfLines={1}>
                {line}
              </Text>
            </View>
          ))}
        </View>
      )}

      <PressableScale
        haptic="none"
        onPress={opts.onApply}
        accessibilityRole="button"
        style={styles.applyTemplateBtn}
      >
        <Feather name="download" size={15} color={ON_BLUE} />
        <Text style={styles.applyTemplateBtnText}>Appliquer cette séance</Text>
      </PressableScale>
    </View>
  );

  const isBlockTargeted = blockTargets.subgroups.length > 0 || blockTargets.athletes.length > 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <FeedbackHost />
      <View style={styles.container}>
        {renderSheetHeader({
          title: 'Course & sprint',
          subtitle: date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
          onClose,
          actionLabel: 'Enregistrer',
          onAction: handleSaveWorkout,
          loading: isSubmitting,
          dimmed: blocks.length === 0,
        })}

        <ScrollView
          style={styles.scroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <TimeField time={sessionTime.time} onChange={sessionTime.setTime} />
          {/* Section: LIEU & ÉQUIPEMENT */}
          <Text style={[styles.sectionCaption, styles.sectionCaptionFirst]}>Lieu & équipement</Text>
          <View style={styles.groupedCard}>
            <View style={styles.contextRow}>
              <View style={styles.contextLabelBox}>
                <View style={styles.rowIcon}>
                  <Feather name="map-pin" size={15} color={BLUE} />
                </View>
                <Text style={styles.rowTitle}>Lieu</Text>
              </View>
              <SegmentedControl
                options={[
                  { key: 'piste', label: 'Piste' },
                  { key: 'cote', label: 'Côte' },
                ]}
                value={surface}
                onChange={setSurface}
                style={styles.contextSegment}
              />
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.contextRow}>
              <View style={styles.contextLabelBox}>
                <View style={styles.rowIcon}>
                  <Feather name="wind" size={15} color={BLUE} />
                </View>
                <Text style={styles.rowTitle}>Chaussures</Text>
              </View>
              <SegmentedControl
                options={[
                  { key: 'pointes', label: 'Pointes' },
                  { key: 'baskets', label: 'Baskets' },
                ]}
                value={equipment}
                onChange={setEquipment}
                style={styles.contextSegment}
              />
            </View>
          </View>

          {/* Section: CONSIGNES */}
          <Text style={styles.sectionCaption}>Consignes de séance</Text>
          <View style={styles.groupedCard}>
            <TextInput
              style={styles.notesInput}
              placeholder="Ajoute une consigne pour tes athlètes (ex. : départ arrêté, relance aux 50 m)…"
              placeholderTextColor={theme.colors.textMuted}
              selectionColor={BLUE}
              multiline
              value={sessionNotes}
              onChangeText={setSessionNotes}
              textAlignVertical="top"
              accessibilityLabel="Consignes de séance"
            />
          </View>

          {/* Section: BLOCS */}
          <View style={styles.sectionRow}>
            <Text style={styles.sectionCaptionInline}>Blocs de course ({blocks.length})</Text>

            {blocks.length > 0 && (
              <PressableScale
                haptic="selection"
                onPress={handleOpenSaveFavoriteModal}
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                accessibilityRole="button"
                style={styles.linkBtn}
              >
                <Feather name="star" size={13} color={BLUE} />
                <Text style={styles.linkBtnText}>Enregistrer en séance type</Text>
              </PressableScale>
            )}
          </View>

          {saveNotice ? renderNotice(saveNotice) : null}

          {blocks.length === 0 ? (
            <View style={[styles.groupedCard, styles.paddedCard]}>
              <EmptyState
                compact
                icon="zap"
                title="Aucun bloc pour l’instant"
                message="Crée tes répétitions de course ou charge une séance type en un geste."
              />
              <View style={styles.actionButtonsContainer}>
                <PressableScale
                  haptic="light"
                  onPress={handleOpenAddSheet}
                  accessibilityRole="button"
                  style={styles.primaryActionBtn}
                >
                  <Feather name="plus" size={18} color={ON_BLUE} />
                  <Text style={styles.primaryActionText}>Ajouter un bloc</Text>
                </PressableScale>

                <PressableScale
                  haptic="light"
                  onPress={handleOpenTemplatesModal}
                  accessibilityRole="button"
                  style={styles.secondaryActionBtn}
                >
                  <Feather name="copy" size={16} color={BLUE} />
                  <Text style={styles.secondaryActionText}>Séances types</Text>
                </PressableScale>
              </View>
            </View>
          ) : (
            <>
              {blocks.map((item, index) => {
                const targetLabel = getTargetsLabel(item.targets);
                return (
                  <PressableScale
                    key={item.id}
                    haptic="light"
                    activeScale={0.98}
                    onPress={() => handleStartEdit(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Modifier ${item.name}`}
                    containerStyle={styles.blockCardContainer}
                    style={styles.blockCard}
                  >
                    <View style={styles.badgeNumber}>
                      <Text style={styles.badgeNumberText}>{index + 1}</Text>
                    </View>

                    <View style={styles.blockCardCenter}>
                      <Text style={styles.blockName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.blockSummary}>{getBlockSummary(item)}</Text>
                      <RunStripMini
                        distances={Array.from({ length: Math.max(1, item.series ?? 1) }).flatMap(() =>
                          blockRuns(item).map((r) => r.distance)
                        )}
                      />
                      {targetLabel ? (
                        <View style={styles.targetBadge}>
                          <Feather name="users" size={11} color={BLUE} />
                          <Text style={styles.targetBadgeText} numberOfLines={1}>
                            {targetLabel}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.blockActions}>
                      <IconButton
                        icon="edit-2"
                        tone="plain"
                        size={36}
                        onPress={() => handleStartEdit(item)}
                        accessibilityLabel={`Modifier ${item.name}`}
                      />
                      <IconButton
                        icon="trash-2"
                        tone="danger"
                        size={36}
                        onPress={() => handleRemoveBlock(item.id)}
                        accessibilityLabel={`Supprimer ${item.name}`}
                      />
                    </View>
                  </PressableScale>
                );
              })}

              <View style={styles.groupedCard}>
                <PressableScale
                  haptic="light"
                  activeScale={0.98}
                  onPress={handleOpenAddSheet}
                  accessibilityRole="button"
                  style={styles.actionRow}
                >
                  <View style={styles.rowIcon}>
                    <Feather name="plus" size={16} color={BLUE} />
                  </View>
                  <Text style={[styles.rowTitle, styles.rowTitleBlue]}>Ajouter un bloc</Text>
                </PressableScale>

                <View style={styles.rowDividerInset} />

                <PressableScale
                  haptic="light"
                  activeScale={0.98}
                  onPress={handleOpenTemplatesModal}
                  accessibilityRole="button"
                  style={styles.actionRow}
                >
                  <View style={styles.rowIcon}>
                    <Feather name="copy" size={15} color={BLUE} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>Séances types</Text>
                    <Text style={styles.rowSub}>Favoris et séances récentes</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                </PressableScale>
              </View>
            </>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>

        {/* ========================================================================= */}
        {/* SHEET MODAL: ADD / EDIT BLOCK                                             */}
        {/* ========================================================================= */}
        <Modal
          visible={isBlockSheetVisible}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setIsBlockSheetVisible(false)}
        >
          <FeedbackHost />
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.container}>
              {renderSheetHeader({
                title: editingBlockId ? 'Modifier le bloc' : 'Nouveau bloc',
                onClose: () => setIsBlockSheetVisible(false),
                actionLabel: editingBlockId ? 'Enregistrer' : 'Ajouter',
                onAction: handleSaveBlockSheet,
              })}

              <ScrollView
                style={styles.scroll}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: 280 }]}
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
              >
                {/* 1. NOM DU BLOC */}
                <Text style={[styles.sectionCaption, styles.sectionCaptionFirst]}>Nom du bloc (optionnel)</Text>
                <View style={styles.groupedCard}>
                  <TextInput
                    style={styles.singleLineInput}
                    placeholder={`Ex. : Bloc ${blocks.length + 1} ou Vitesse max`}
                    placeholderTextColor={theme.colors.textMuted}
                    selectionColor={BLUE}
                    value={blockName}
                    onChangeText={setBlockName}
                    accessibilityLabel="Nom du bloc"
                  />
                </View>

                {/* 2. COURSES : saisie express, frise, forme */}
                <Text style={styles.sectionCaption}>Courses</Text>
                <View style={[styles.groupedCard, styles.paddedCard]}>
                  <View style={[styles.expressBox, expressError ? styles.inputBoxError : null]}>
                    <TextInput
                      style={styles.expressInput}
                      value={expressText}
                      onChangeText={handleExpressChange}
                      onSelectionChange={(e) => {
                        expressSelection.current = e.nativeEvent.selection;
                      }}
                      keyboardType="number-pad"
                      placeholder="150-200-150 ou 3x150"
                      placeholderTextColor={theme.colors.textMuted}
                      selectionColor={BLUE}
                      autoCorrect={false}
                      maxLength={60}
                      accessibilityLabel="Courses du bloc, par exemple 150-200-150 ou 3x150"
                    />
                  </View>
                  <View style={styles.keysRow}>
                    {[
                      { sym: '-', label: '–', a11y: 'Insérer un tiret' },
                      { sym: 'x', label: '×', a11y: 'Insérer le signe fois' },
                      { sym: '(', label: '(', a11y: 'Ouvrir une parenthèse' },
                      { sym: ')', label: ')', a11y: 'Fermer une parenthèse' },
                    ].map((k) => (
                      <PressableScale
                        key={k.sym}
                        haptic="selection"
                        activeScale={0.9}
                        onPress={() => insertInExpress(k.sym)}
                        accessibilityRole="button"
                        accessibilityLabel={k.a11y}
                        style={styles.keyChip}
                      >
                        <Text style={styles.keyChipText}>{k.label}</Text>
                      </PressableScale>
                    ))}
                  </View>
                  {expressError ? (
                    <View style={styles.fieldErrorRow}>
                      <Feather name="alert-circle" size={13} color={theme.colors.error} />
                      <Text style={styles.fieldErrorText}>{expressError}</Text>
                    </View>
                  ) : (
                    <Text style={styles.helperText}>
                      Sépare les distances par un tiret : 150-200-150. « 3x150 » répète, « 2x(…) » fait des séries.
                    </Text>
                  )}

                  <View style={styles.stripBox}>
                    <RunStrip
                      items={variedRuns.map((r) => ({
                        distance: r.distance,
                        top: blockIntensity === null ? `${r.intensity}%` : undefined,
                      }))}
                      gaps={variedRuns.slice(1).map(() => ({ label: formatRestShort(restReps) }))}
                      selectedIndex={selectedRunIdx}
                      onPressItem={handleSelectRun}
                      labelFor={(i) => `Course ${i + 1}, ${variedRuns[i]?.distance} mètres à ${variedRuns[i]?.intensity} %. Toucher pour modifier`}
                    />
                  </View>

                  {selectedRunIdx !== null && variedRuns[selectedRunIdx] ? (
                    <View style={styles.runEditor}>
                      <View style={styles.runEditorHead}>
                        <Text style={styles.rowTitle}>Course {selectedRunIdx + 1}</Text>
                        <IconButton
                          icon="trash-2"
                          tone="danger"
                          size={34}
                          onPress={() => handleRemoveRunFromBlock(selectedRunIdx)}
                          accessibilityLabel={`Supprimer la course ${selectedRunIdx + 1}`}
                        />
                      </View>
                      <View style={styles.paramRowTight}>
                        <Text style={styles.rowSub}>Distance</Text>
                        <View style={styles.distanceInputBox}>
                          <TextInput
                            style={styles.distanceInputField}
                            keyboardType="number-pad"
                            value={selectedDistanceText}
                            onChangeText={handleSelectedDistanceChange}
                            maxLength={5}
                            selectTextOnFocus
                            selectionColor={BLUE}
                            accessibilityLabel={`Distance de la course ${selectedRunIdx + 1}, en mètres`}
                          />
                          <Text style={styles.unitText}>m</Text>
                        </View>
                      </View>
                      <View style={styles.paramRowTight}>
                        <Text style={styles.rowSub}>Intensité</Text>
                        {renderStepper(
                          `${variedRuns[selectedRunIdx].intensity}%`,
                          `l’intensité de la course ${selectedRunIdx + 1}`,
                          () => handleSelectedIntensity(-5),
                          () => handleSelectedIntensity(5)
                        )}
                      </View>
                    </View>
                  ) : (
                    <Text style={styles.helperText}>Touche une barre pour changer sa distance ou son intensité.</Text>
                  )}

                  <View style={styles.shapeRow}>
                    {(
                      [
                        { key: 'identical', label: 'Identiques' },
                        { key: 'pyramid', label: 'Pyramide' },
                        { key: 'up', label: 'Montante' },
                        { key: 'down', label: 'Descendante' },
                      ] as { key: RunShape; label: string }[]
                    ).map((opt) => {
                      const on = currentShape === opt.key;
                      return (
                        <PressableScale
                          key={opt.key}
                          haptic="selection"
                          activeScale={0.95}
                          onPress={() => handleApplyShape(opt.key)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`Forme ${opt.label}`}
                          style={[styles.shapeChip, on && styles.shapeChipOn]}
                        >
                          <Text style={[styles.shapeChipText, on && styles.shapeChipTextOn]}>{opt.label}</Text>
                        </PressableScale>
                      );
                    })}
                  </View>

                  <PressableScale
                    haptic="selection"
                    activeScale={0.98}
                    onPress={handleAddRunToBlock}
                    accessibilityRole="button"
                    style={styles.addRunRow}
                  >
                    <Feather name="plus" size={16} color={BLUE} />
                    <Text style={[styles.rowTitle, styles.rowTitleBlue]}>Ajouter une course</Text>
                    <Text style={styles.volumeText}>
                      {(variedRuns.reduce((t, r) => t + r.distance, 0) * seriesCount).toLocaleString('fr-FR')} m
                    </Text>
                  </PressableScale>
                </View>

                {/* Séries & intensité */}
                <Text style={styles.sectionCaption}>Séries & intensité</Text>
                <View style={styles.groupedCard}>
                  <View style={styles.paramRow}>
                    <View style={styles.paramLabelBox}>
                      <Text style={styles.rowTitle}>Séries</Text>
                      <Text style={styles.rowSub}>
                        {seriesCount > 1
                          ? `${formatRunPatternLabel(variedRuns.map((r) => r.distance), seriesCount)}`
                          : 'Répète toutes les courses du bloc'}
                      </Text>
                    </View>
                    {renderStepper(String(seriesCount), 'les séries', () => handleChangeSeries(-1), () => handleChangeSeries(1))}
                  </View>

                  <View style={styles.rowDivider} />

                  <View style={styles.paramRow}>
                    <View style={styles.paramLabelBox}>
                      <Text style={styles.rowTitle}>Intensité</Text>
                      <Text style={styles.rowSub}>
                        {blockIntensity === null ? 'Différente selon les courses' : 'Toutes les courses, de 5 % à 100 %'}
                      </Text>
                    </View>
                    {renderStepper(
                      blockIntensity === null ? '—' : `${blockIntensity}%`,
                      'l’intensité de toutes les courses',
                      () => handleChangeAllIntensity(-5),
                      () => handleChangeAllIntensity(5)
                    )}
                  </View>

                  {allSameDistance ? (
                    <>
                      <View style={styles.rowDivider} />
                      <View style={styles.paramRow}>
                        <View style={styles.paramLabelBox}>
                          <Text style={styles.rowTitle}>Objectif chrono</Text>
                          <Text style={styles.rowSub}>Facultatif, par course (ex. 7,20)</Text>
                        </View>
                        <TextInput
                          style={styles.targetTimeInput}
                          value={targetTimeText}
                          onChangeText={(t) => setTargetTimeText(t.replace(/[^0-9.,:]/g, '').slice(0, 8))}
                          keyboardType="numbers-and-punctuation"
                          placeholder="—"
                          placeholderTextColor={theme.colors.textMuted}
                          selectionColor={theme.colors.sprintyBlue}
                          accessibilityLabel="Objectif chrono par course, en secondes"
                        />
                      </View>
                    </>
                  ) : null}
                </View>

                {/* 3. TEMPS DE RÉCUPÉRATION */}
                <Text style={styles.sectionCaption}>Temps de récupération</Text>
                <View style={styles.groupedCard}>
                  <PressableScale
                    haptic="selection"
                    activeScale={0.98}
                    onPress={() => setIsRestRepsPickerVisible(true)}
                    accessibilityRole="button"
                    style={styles.clickableRow}
                  >
                    <View style={styles.clickableRowLeft}>
                      <Text style={styles.rowTitle}>Repos entre courses</Text>
                      <Text style={styles.rowSub}>Entre deux courses du bloc</Text>
                    </View>
                    <View style={styles.clickableRowRight}>
                      <Text style={styles.clickableRowValue}>{formatRestDisplay(restReps)}</Text>
                      <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                    </View>
                  </PressableScale>

                  <View style={styles.rowDivider} />

                  {seriesCount > 1 ? (
                    <>
                      <PressableScale
                        haptic="selection"
                        activeScale={0.98}
                        onPress={() => setIsRestSeriesPickerVisible(true)}
                        accessibilityRole="button"
                        style={styles.clickableRow}
                      >
                        <View style={styles.clickableRowLeft}>
                          <Text style={styles.rowTitle}>Repos entre séries</Text>
                          <Text style={styles.rowSub}>Après la dernière course de chaque série</Text>
                        </View>
                        <View style={styles.clickableRowRight}>
                          <Text style={styles.clickableRowValue}>{formatRestDisplay(restSeries)}</Text>
                          <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                        </View>
                      </PressableScale>

                      <View style={styles.rowDivider} />
                    </>
                  ) : null}

                  <PressableScale
                    haptic="selection"
                    activeScale={0.98}
                    onPress={() => setIsRestBlockPickerVisible(true)}
                    accessibilityRole="button"
                    style={styles.clickableRow}
                  >
                    <View style={styles.clickableRowLeft}>
                      <Text style={styles.rowTitle}>Repos après le bloc</Text>
                      <Text style={styles.rowSub}>Avant d’attaquer le bloc suivant</Text>
                    </View>
                    <View style={styles.clickableRowRight}>
                      <Text style={styles.clickableRowValue}>{formatRestDisplay(restBlock)}</Text>
                      <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                    </View>
                  </PressableScale>
                </View>

                {/* 4. CIBLE DU BLOC */}
                <Text style={styles.sectionCaption}>Cible spécifique (optionnel)</Text>
                <View style={styles.groupedCard}>
                  <PressableScale
                    haptic="selection"
                    activeScale={0.98}
                    onPress={() => setIsMultiTargetModalVisible(true)}
                    accessibilityRole="button"
                    style={styles.clickableRow}
                  >
                    <View style={styles.rowIcon}>
                      <Feather name="users" size={15} color={BLUE} />
                    </View>
                    <View style={styles.clickableRowLeft}>
                      <Text style={styles.rowTitle}>Cibler ce bloc</Text>
                      <Text style={[styles.rowSub, isBlockTargeted && styles.rowSubBlue]}>
                        {!isBlockTargeted
                          ? 'Tout le groupe'
                          : `${blockTargets.subgroups.length} sous-groupe(s), ${blockTargets.athletes.length} athlète(s)`}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                  </PressableScale>
                </View>

                <View style={{ height: 40 }} />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* ========================================================================= */}
        {/* MODAL: SÉANCES TYPES (Favoris & 5 dernières créées)                       */}
        {/* ========================================================================= */}
        <Modal
          visible={isTemplatesModalVisible}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setIsTemplatesModalVisible(false)}
        >
          <FeedbackHost />
          <View style={styles.container}>
            {renderSheetHeader({
              title: 'Séances types',
              subtitle: 'Favoris et séances récentes',
              onClose: () => setIsTemplatesModalVisible(false),
            })}

            <View style={styles.tabsWrap}>
              <SegmentedControl
                options={[
                  { key: 'favorites', label: `Favoris (${favoriteTemplates.length})` },
                  { key: 'recents', label: `Récentes (${recentWorkouts.length})` },
                ]}
                value={templatesTab}
                onChange={setTemplatesTab}
              />
            </View>

            {isLoadingTemplates ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator size="large" color={BLUE} />
              </View>
            ) : (
              <ScrollView
                style={styles.scroll}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.templatesScrollContent}
              >
                {/* TAB 1: FAVORIS */}
                {templatesTab === 'favorites' &&
                  (favoriteTemplates.length === 0 ? (
                    <View style={styles.groupedCard}>
                      <EmptyState
                        compact
                        icon="star"
                        title="Aucune séance type"
                        message="Crée une séance puis touche « Enregistrer en séance type » pour la retrouver ici."
                      />
                    </View>
                  ) : (
                    favoriteTemplates.map((tpl) =>
                      renderTemplateCard({
                        key: tpl.id,
                        title: tpl.name,
                        surfaceVal: tpl.surface,
                        equipVal: tpl.equipment,
                        blocksCount: tpl.blocks?.length || 0,
                        lines: (tpl.blocks || []).map((b) => b.name || getBlockSummary(b)),
                        onApply: () => handleApplyTemplate(tpl, false),
                        onDelete: () => handleDeleteFavorite(tpl.id),
                      })
                    )
                  ))}

                {/* TAB 2: RÉCENTES */}
                {templatesTab === 'recents' &&
                  (recentWorkouts.length === 0 ? (
                    <View style={styles.groupedCard}>
                      <EmptyState
                        compact
                        icon="clock"
                        title="Aucune séance récente"
                        message="Tes 5 dernières séances apparaîtront ici pour les réutiliser en un geste."
                      />
                    </View>
                  ) : (
                    recentWorkouts.map((w, wIdx) => {
                      const dateFormatted = new Date(w.date_prevue).toLocaleDateString('fr-FR', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      });
                      const blocksCount = w.blocks?.length || 1;
                      const surfaceVal =
                        w.measures?.surface || (w.type_seance?.toLowerCase().includes('côte') ? 'cote' : 'piste');
                      const equipVal =
                        w.measures?.equipment || (w.description?.toLowerCase().includes('basket') ? 'baskets' : 'pointes');

                      return renderTemplateCard({
                        key: String(w.id || wIdx),
                        title: `Séance du ${dateFormatted}`,
                        surfaceVal,
                        equipVal,
                        blocksCount,
                        lines: (w.blocks || [])
                          .slice(0, 3)
                          .map((b: any, bIdx: number) => b.name || `Bloc ${bIdx + 1}`),
                        onApply: () => handleApplyTemplate(w, true),
                      });
                    })
                  ))}

                <View style={{ height: 40 }} />
              </ScrollView>
            )}
          </View>
        </Modal>

        {/* ========================================================================= */}
        {/* MODAL: ENREGISTRER COMME SÉANCE TYPE FAVORITE                             */}
        {/* ========================================================================= */}
        <Modal
          visible={isSaveFavoriteModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setIsSaveFavoriteModalVisible(false)}
        >
          <FeedbackHost />
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.alertBackdrop}>
              <View style={styles.alertModalCard}>
                <View style={styles.alertIconCircle}>
                  <Feather name="star" size={22} color={BLUE} />
                </View>

                <Text style={styles.alertTitle}>Enregistrer en séance type</Text>
                <Text style={styles.alertSubtitle}>
                  Donne un titre à cette séance pour la retrouver facilement dans tes favoris.
                </Text>

                <Input
                  value={favoriteTitleInput}
                  onChangeText={(t) => {
                    setFavoriteTitleInput(t);
                    if (favoriteTitleError) setFavoriteTitleError(null);
                  }}
                  placeholder="Ex. : Lactique 120-150-120 ou Vitesse 4 × 60 m"
                  autoFocus
                  selectTextOnFocus
                  returnKeyType="done"
                  onSubmitEditing={handleConfirmSaveFavorite}
                  error={favoriteTitleError || undefined}
                  containerStyle={styles.alertInputContainer}
                  accessibilityLabel="Nom de la séance type"
                />

                <View style={styles.alertActionsRow}>
                  <Button
                    title="Annuler"
                    variant="secondary"
                    onPress={() => setIsSaveFavoriteModalVisible(false)}
                    disabled={isSavingFavorite}
                    style={styles.alertBtn}
                  />
                  <Button
                    title="Enregistrer"
                    onPress={handleConfirmSaveFavorite}
                    loading={isSavingFavorite}
                    style={styles.alertBtn}
                  />
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* REST PICKER MODALS */}
        <RestTimePickerModal
          visible={isRestRepsPickerVisible}
          initialSeconds={restReps}
          title="Repos entre répétitions"
          onClose={() => setIsRestRepsPickerVisible(false)}
          onConfirm={(secs: number) => setRestReps(secs)}
        />

        <RestTimePickerModal
          visible={isRestSeriesPickerVisible}
          initialSeconds={restSeries}
          title="Repos entre séries"
          onClose={() => setIsRestSeriesPickerVisible(false)}
          onConfirm={(secs: number) => setRestSeries(secs)}
        />

        <RestTimePickerModal
          visible={isRestBlockPickerVisible}
          initialSeconds={restBlock}
          title="Repos après le bloc"
          onClose={() => setIsRestBlockPickerVisible(false)}
          onConfirm={(secs: number) => setRestBlock(secs)}
        />

        <MultiTargetSelectorModal
          visible={isMultiTargetModalVisible}
          onClose={() => setIsMultiTargetModalVisible(false)}
          onSave={setBlockTargets}
          initialTarget={blockTargets}
          title="Cibler le bloc"
        />
      </View>
    </Modal>
  );
};

const C = staticTheme.colors;

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: C.backdrop,
  },

  // Sheet header (shared by every full-screen sheet of the builder)
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: C.backdrop,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
  },
  sheetHeaderTitles: {
    flex: 1,
    marginHorizontal: 12,
  },
  sheetHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: C.text,
  },
  sheetHeaderSubtitle: {
    fontSize: 13,
    marginTop: 1,
    color: C.textSecondary,
    textTransform: 'capitalize',
  },
  headerPill: {
    height: 38,
    minWidth: 88,
    paddingHorizontal: 16,
    borderRadius: 19,
    borderCurve: 'continuous',
    backgroundColor: BLUE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerPillDimmed: {
    opacity: 0.45,
  },
  headerPillText: {
    color: ON_BLUE,
    fontSize: 15,
    fontWeight: '700',
  },
  headerSpacer: {
    width: 38,
  },

  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 40,
  },

  // Section labels
  sectionCaption: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: C.textSecondary,
    marginTop: 24,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionCaptionFirst: {
    marginTop: 16,
  },
  sectionRow: {
    marginTop: 24,
    marginBottom: 8,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionCaptionInline: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: C.textSecondary,
  },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  linkBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: BLUE,
  },

  // Cards
  groupedCard: {
    ...glassSurface,
    borderRadius: 22,
    borderCurve: 'continuous',
  },
  paddedCard: {
    padding: 16,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.hairline,
    marginHorizontal: 16,
  },
  rowDividerInset: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.hairline,
    marginLeft: 60,
    marginRight: 16,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: BLUE_TINT,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: C.text,
  },
  rowTitleBlue: {
    color: BLUE,
    fontWeight: '700',
  },
  rowSub: {
    fontSize: 13,
    marginTop: 2,
    color: C.textSecondary,
  },
  rowSubBlue: {
    color: BLUE,
    fontWeight: '600',
  },
  expressBox: {
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: C.glassFill,
    paddingHorizontal: 14,
    height: 52,
    justifyContent: 'center',
  },
  expressInput: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.3,
    paddingVertical: 0,
    color: C.text,
  },
  keysRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  keyChip: {
    minWidth: 48,
    height: 36,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: C.sprintyMuted,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  keyChipText: {
    fontSize: 18,
    fontWeight: '800',
    color: BLUE,
  },
  stripBox: {
    marginTop: 14,
  },
  runEditor: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
    gap: 10,
  },
  runEditorHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  paramRowTight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  shapeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 14,
  },
  shapeChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: C.surface,
  },
  shapeChipOn: {
    backgroundColor: BLUE,
    borderColor: BLUE,
  },
  shapeChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.text,
  },
  shapeChipTextOn: {
    color: ON_BLUE,
  },
  addRunRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
  },
  volumeText: {
    marginLeft: 'auto',
    fontSize: 14,
    fontWeight: '800',
    color: C.text,
    fontVariant: ['tabular-nums'],
  },
  helperText: {
    fontSize: 13,
    lineHeight: 18,
    color: C.textSecondary,
    marginTop: 10,
    paddingHorizontal: 2,
  },

  // Inline notices / errors
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: RED_TINT,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: C.error,
  },
  fieldErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginTop: 8,
  },
  fieldErrorText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.error,
  },
  inputBoxError: {
    borderColor: C.error,
    backgroundColor: RED_TINT,
  },

  // Context (lieu / chaussures)
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 60,
  },
  contextLabelBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginRight: 12,
  },
  contextSegment: {
    width: 176,
  },

  // Inputs
  notesInput: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    fontSize: 15,
    minHeight: 96,
    lineHeight: 21,
    color: C.text,
  },
  singleLineInput: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 50,
    fontSize: 15,
    color: C.text,
  },

  // Empty state actions
  actionButtonsContainer: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: BLUE,
  },
  primaryActionText: {
    color: ON_BLUE,
    fontSize: 16,
    fontWeight: '800',
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: BLUE_TINT,
  },
  secondaryActionText: {
    fontSize: 16,
    fontWeight: '700',
    color: BLUE,
  },

  // Block cards
  blockCardContainer: {
    marginBottom: 10,
  },
  blockCard: {
    ...glassSurface,
    borderRadius: 22,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 8,
  },
  badgeNumber: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: BLUE,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  badgeNumberText: {
    color: ON_BLUE,
    fontSize: 13,
    fontWeight: '800',
  },
  blockCardCenter: {
    flex: 1,
    marginRight: 4,
  },
  blockName: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: C.text,
  },
  blockSummary: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
    color: C.textSecondary,
  },
  targetBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: BLUE_TINT,
    maxWidth: '100%',
  },
  targetBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: BLUE,
    flexShrink: 1,
  },
  blockActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },

  // Block sheet: distance / steppers
  distanceInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: C.glassFill,
    paddingHorizontal: 14,
    height: 50,
    minWidth: 120,
  },
  distanceInputField: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'right',
    width: 72,
    paddingVertical: 0,
    color: C.text,
  },
  unitText: {
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 4,
    color: BLUE,
  },
  targetTimeInput: {
    width: 96,
    flexShrink: 0,
    height: 40,
    borderRadius: 12,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: C.text,
    backgroundColor: C.glassFill,
  },
  paramRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  paramLabelBox: {
    flex: 1,
    marginRight: 12,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.glassFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValueText: {
    fontSize: 18,
    fontWeight: '800',
    minWidth: 52,
    textAlign: 'center',
    color: C.text,
    fontVariant: ['tabular-nums'],
  },
  clickableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 60,
  },
  clickableRowLeft: {
    flex: 1,
    marginRight: 12,
  },
  clickableRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  clickableRowValue: {
    fontSize: 15,
    fontWeight: '700',
    color: BLUE,
  },

  // Block sheet: varied runs

  // Templates sheet
  tabsWrap: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  loadingBox: {
    padding: 40,
    alignItems: 'center',
  },
  templatesScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 40,
  },
  templateCard: {
    ...glassCard,
    marginBottom: 12,
  },
  templateCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  templateCardTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
    flex: 1,
    marginRight: 8,
    color: C.text,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: BLUE_TINT,
  },
  metaPillNeutral: {
    backgroundColor: C.glassFill,
  },
  metaPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: BLUE,
  },
  metaPillTextNeutral: {
    color: C.textSecondary,
  },
  templateBlocksPreview: {
    marginBottom: 14,
    gap: 4,
  },
  previewLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: C.textMuted,
    marginRight: 8,
  },
  previewLineText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: C.textSecondary,
  },
  applyTemplateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: BLUE,
  },
  applyTemplateBtnText: {
    color: ON_BLUE,
    fontSize: 15,
    fontWeight: '700',
  },

  // Save-as-favorite dialog
  alertBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  alertModalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: C.surface,
    padding: 20,
    alignItems: 'center',
  },
  alertIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: BLUE_TINT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  alertTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: 6,
    textAlign: 'center',
    color: C.text,
  },
  alertSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
    color: C.textSecondary,
  },
  alertInputContainer: {
    marginBottom: 16,
  },
  alertActionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  alertBtn: {
    flex: 1,
    height: 48,
    paddingHorizontal: 12,
  },
});
