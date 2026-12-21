export interface Anomaly {
  endpoint: string;
  window: string;      // human-readable window description
  spikeFactor: number; // multiplier vs baseline
  severity: 'low' | 'medium' | 'high';
  likelyCause: string;
}

export interface Recommendation {
  action: string;
  priority: 'low' | 'medium' | 'high';
}

export interface AnomalyReport {
  summary: string;
  anomalies: Anomaly[];
  recommendations: Recommendation[];
  baseline: {
    totalEvents: number;
    windowDays: number;
    topEndpoint: string | null;
  };
}

export interface EndpointStats {
  endpoint: string;
  count: number;
  shareOfTotal: number;
  hourlyAvg: number;
  hourlyMax: number;
  maxHour: string | null;
}

export interface UsageSummary {
  tenantId: string;
  windowDays: number;
  totalEvents: number;
  endpoints: EndpointStats[];
  hourlyTotals: Array<{ hour: string; count: number }>;
}
