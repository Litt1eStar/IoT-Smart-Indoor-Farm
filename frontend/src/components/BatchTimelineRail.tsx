import { useEffect, useState } from 'react';
import { Check, Clock, Droplets, Hand, Sparkles, Sun, Thermometer, Wind } from 'lucide-react';
import type { OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse;
  onGoToBatchTab: () => void;
}

export function BatchTimelineRail({ overview, onGoToBatchTab }: Props) {
  const batch = overview.activeBatch;
  const [selectedOrder, setSelectedOrder] = useState<number>(batch?.currentStageOrder ?? 1);

  useEffect(() => {
    if (batch?.currentStageOrder) {
      setSelectedOrder(batch.currentStageOrder);
    }
  }, [batch?.currentStageOrder]);

  if (!batch) return null;

  const daysSinceStart = Math.max(
    1,
    Math.floor((Date.now() - new Date(batch.startedAt).getTime()) / (24 * 3600 * 1000)) + 1
  );

  const expectedHarvestDate = new Date(
    new Date(batch.startedAt).getTime() + 8 * 24 * 3600 * 1000
  ).toLocaleDateString('th-TH', { dateStyle: 'medium' });

  const curStage = batch.currentStage;
  const targetHours = curStage ? curStage.durationHours + batch.stageExtendedHours : 0;
  const elapsedHours = Math.max(
    0,
    (Date.now() - new Date(batch.stageStartedAt).getTime()) / 3600000
  );
  const activeStagePct =
    targetHours > 0 ? Math.min(100, Math.round((elapsedHours / targetHours) * 100)) : 100;

  const totalStages = Math.max(1, batch.allStages.length);
  const completedCount = Math.max(0, batch.currentStageOrder - 1);
  const overallFraction = Math.min(
    1,
    (completedCount + activeStagePct / 100) / totalStages
  );

  const inspectedStage =
    batch.allStages.find((s) => s.stageOrder === selectedOrder) ?? curStage;
  const isViewingActive = inspectedStage?.stageOrder === batch.currentStageOrder;
  const isInspectedDone = (inspectedStage?.stageOrder ?? 0) < batch.currentStageOrder;

  return (
    <section
      aria-label="ไทม์ไลน์สถานะรอบการปลูกปัจจุบัน"
      className="surface-elevated rounded-2xl p-5 sm:p-6"
    >
      {/* Top Mission Header */}
      <div className="flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-pill bg-accent-soft px-3 py-0.5 font-mono text-xs font-medium text-accent tabular-nums">
              รอบที่ #{batch.batchNumber}
            </span>
            <span className="rounded-pill bg-yellow-soft px-3 py-0.5 font-mono text-xs font-bold text-ink tabular-nums">
              วันที่ {daysSinceStart} ของรอบ
            </span>
            <span className="font-mono text-xs text-muted tabular-nums">
              เมล็ดแห้ง {batch.seedWeightG} กรัม
            </span>
          </div>
          <h2 className="font-display text-xl font-bold text-ink sm:text-2xl">
            เส้นทางความคืบหน้ารอบการปลูกต้นอ่อนทานตะวัน
          </h2>
        </div>

        <div className="text-left sm:text-right">
          <p className="text-xs text-muted">คาดว่าจะเก็บเกี่ยว</p>
          <p className="font-mono text-sm font-bold text-ink tabular-nums">
            {expectedHarvestDate}
          </p>
        </div>
      </div>

      {/* Connected 6-Stage Milestone Rail */}
      <div className="relative mt-6">
        <div className="hidden md:block">
          <div className="mx-8 h-1.5 overflow-hidden rounded-pill bg-paper-3">
            <div
              className="scale-bar-fill h-full w-full rounded-pill bg-kmutt-orange"
              style={{ transform: `scaleX(${overallFraction})` }}
            />
          </div>
        </div>

        <ol className="relative mt-3 grid grid-cols-1 gap-3 md:-mt-4 md:grid-cols-6 md:gap-2">
          {batch.allStages.map((s) => {
            const done = s.stageOrder < batch.currentStageOrder;
            const active = s.stageOrder === batch.currentStageOrder;
            const selected = s.stageOrder === selectedOrder;

            return (
              <li key={s.stageOrder} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(s.stageOrder)}
                  className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors md:flex-col md:items-center md:text-center ${
                    selected ? 'bg-paper-3' : 'hover:bg-paper-3'
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-pill font-mono text-xs font-bold tabular-nums transition-colors ${
                      done
                        ? 'bg-kmutt-orange text-accent-ink'
                        : active
                        ? 'bg-kmutt-yellow text-ink ring-4 ring-accent-soft'
                        : 'border border-rule-2 bg-paper-2 text-muted'
                    }`}
                  >
                    {done ? <Check className="h-4 w-4" aria-hidden="true" /> : s.stageOrder}
                  </span>

                  <div className="min-w-0 flex-1 md:w-full">
                    <p
                      className={`truncate text-xs font-medium ${
                        active ? 'font-bold text-ink' : done ? 'text-ink' : 'text-muted'
                      }`}
                    >
                      {s.nameTh}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {done
                        ? 'สำเร็จแล้ว'
                        : active
                        ? `กำลังทำ (${activeStagePct}%)`
                        : s.stageType === 'human'
                        ? 'คนทำ'
                        : `${s.durationHours} ชม.`}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Expanded Stage Spotlight Panel */}
      {inspectedStage && (
        <div
          className={`mt-5 rounded-xl p-5 transition-colors ${
            isViewingActive ? 'bg-yellow-soft' : 'bg-paper-3'
          }`}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                    isViewingActive
                      ? 'bg-accent text-accent-ink'
                      : isInspectedDone
                      ? 'bg-ok-soft text-ok'
                      : 'bg-paper-2 text-muted'
                  }`}
                >
                  {isViewingActive ? (
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                  ) : isInspectedDone ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3 w-3" aria-hidden="true" />
                  )}
                  {isViewingActive
                    ? 'ขั้นตอนปัจจุบัน'
                    : isInspectedDone
                    ? 'เสร็จสิ้นแล้ว'
                    : 'ขั้นตอนถัดไป'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-pill bg-paper-2 px-2.5 py-0.5 text-xs font-medium text-ink-2">
                  {inspectedStage.stageType === 'human' ? (
                    <Hand className="h-3 w-3 text-accent" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3 w-3 text-ok" aria-hidden="true" />
                  )}
                  {inspectedStage.stageType === 'human'
                    ? 'งานที่ผู้ใช้ต้องยืนยัน'
                    : 'ระบบควบคุมอัตโนมัติ'}
                </span>
              </div>

              <h3 className="font-display text-lg font-bold text-ink">
                ขั้นตอนที่ {inspectedStage.stageOrder}: {inspectedStage.nameTh}
              </h3>

              {inspectedStage.instructions_th && (
                <p className="max-w-2xl text-sm text-ink-2">
                  {inspectedStage.instructions_th}
                </p>
              )}

              {/* Target Recipe Chips */}
              <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-xs text-ink-2 tabular-nums">
                <span className="inline-flex items-center gap-1 rounded-pill bg-paper-2 px-2.5 py-1">
                  <Thermometer className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  {inspectedStage.tempMinC} ถึง {inspectedStage.tempMaxC} °C
                </span>
                <span className="inline-flex items-center gap-1 rounded-pill bg-paper-2 px-2.5 py-1">
                  <Wind className="h-3.5 w-3.5 text-water" aria-hidden="true" />
                  {inspectedStage.rhMinPct} ถึง {inspectedStage.rhMaxPct}%
                </span>
                <span className="inline-flex items-center gap-1 rounded-pill bg-paper-2 px-2.5 py-1">
                  <Sun className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
                  แสง {inspectedStage.lightHoursPerDay} ชม./วัน
                </span>
                <span className="inline-flex items-center gap-1 rounded-pill bg-paper-2 px-2.5 py-1">
                  <Droplets className="h-3.5 w-3.5 text-water" aria-hidden="true" />
                  รดน้ำ {inspectedStage.wateringPulsesPerDay} ครั้ง/วัน
                </span>
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-3 lg:w-72">
              {isViewingActive && targetHours > 0 && (
                <div className="space-y-2 border-t border-rule pt-3 lg:border-t-0 lg:pt-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">ความคืบหน้าเวลา</span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {elapsedHours.toFixed(1)} / {targetHours} ชม.
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-pill bg-paper-2">
                    <div
                      className="scale-bar-fill h-full w-full rounded-pill bg-kmutt-orange"
                      style={{ transform: `scaleX(${activeStagePct / 100})` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onGoToBatchTab}
                className="inline-flex h-10 w-full items-center justify-center whitespace-nowrap rounded-pill bg-accent px-5 text-sm font-medium text-accent-ink transition-colors hover:opacity-90"
              >
                จัดการขั้นตอนและบันทึกเหตุการณ์
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
