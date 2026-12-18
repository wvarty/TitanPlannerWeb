export interface Write { name: string; value: number }
/** the vehicle's parameters, as the interface has them */
export interface ParamValues { get(name: string): { value: number } | undefined; has(name: string): boolean }
