// What office people do (Settings -> Team). Pure. "Job costing" also opens the Job costing page to office staff.
export const DUTIES = [
  ["salesperson", "Salesperson"],
  ["project_manager", "Project manager"],
  ["job_costing", "Job costing"],
] as const;
export type Duty = (typeof DUTIES)[number][0];
export const DUTY_KEYS = DUTIES.map((d) => d[0]) as Duty[];
export const dutyLabel = (d: string) => DUTIES.find((x) => x[0] === d)?.[1] ?? d;
