export { cx, Field, Icon } from '../components/index.ts'
import { cssColor, plotColor } from '../plots/index.ts'

/** A field's box: in its line's color while it is on the graph. */
export const PlotDot = ({ color }: { color: number | undefined }) => <i className="lb-dot" style={color === undefined ? undefined : { background: cssColor(plotColor(color)), borderColor: cssColor(plotColor(color)) }} />
