import styles from './ReportMetricsStrip.module.css';

export type Metric = { label: string; value: string; unit?: string; context: string; detail?: string };

export default function ReportMetricValues({ label, metrics }: { label: string; metrics: readonly Metric[] }) {
  return (
    <section className={styles.strip} aria-label={label}>
      <dl className={styles.metrics}>
        {metrics.map((metric) => (
          <div className={styles.metric} key={metric.label}>
            <dt className={styles.label}>{metric.label}</dt>
            <dd className={styles.value}>
              {metric.value}
              {metric.unit && <span className={styles.unit}>{metric.unit}</span>}
            </dd>
            <dd className={styles.context}>{metric.context}</dd>
            {metric.detail && <dd className={styles.detail}>{metric.detail}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
