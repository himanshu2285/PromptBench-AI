"use client";

import dynamic from "next/dynamic";
import type { ComponentType, CSSProperties } from "react";

import { Skeleton } from "@/components/ui/primitives";

export type PlotData = Record<string, any>;
export type PlotLayout = Record<string, any>;

interface PlotProps {
  data: PlotData[];
  layout?: PlotLayout;
  config?: Record<string, any>;
  style?: CSSProperties;
  className?: string;
  useResizeHandler?: boolean;
  onClick?: (e: any) => void;
}

const Plot = dynamic(
  async () => {
    const [{ default: Plotly }, { default: createPlotlyComponent }] = await Promise.all([
      import("plotly.js-dist-min"),
      import("react-plotly.js/factory"),
    ]);
    return createPlotlyComponent(Plotly) as ComponentType<PlotProps>;
  },
  { ssr: false, loading: () => <Skeleton className="h-full min-h-[160px] w-full" /> },
);

export const AXIS = {
  gridcolor: "rgba(148,155,200,0.08)",
  zerolinecolor: "rgba(148,155,200,0.14)",
  linecolor: "rgba(148,155,200,0.14)",
  tickfont: { color: "#6B6E8C", size: 11 },
  title: { font: { color: "#9A9CB8", size: 11 } },
  automargin: true,
};

export function baseLayout(extra: PlotLayout = {}): PlotLayout {
  return {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: "var(--font-body), system-ui, sans-serif", color: "#9A9CB8", size: 12 },
    margin: { l: 8, r: 8, t: 8, b: 8 },
    hoverlabel: { bgcolor: "#151829", bordercolor: "rgba(148,155,200,0.25)", font: { color: "#E8E9F3", size: 12 } },
    legend: { orientation: "h", x: 0, y: 1.14, font: { color: "#9A9CB8", size: 11 }, bgcolor: "rgba(0,0,0,0)" },
    showlegend: false,
    ...extra,
    xaxis: { ...AXIS, ...(extra.xaxis || {}) },
    yaxis: { ...AXIS, ...(extra.yaxis || {}) },
  };
}

export function Chart({ data, layout, height = 280, onClick }: { data: PlotData[]; layout?: PlotLayout; height?: number; onClick?: (e: any) => void }) {
  return (
    <div style={{ height }} className="w-full">
      <Plot
        data={data}
        layout={{ ...baseLayout(layout), autosize: true }}
        config={{ displaylogo: false, responsive: true, displayModeBar: false }}
        style={{ width: "100%", height: "100%" }}
        useResizeHandler
        onClick={onClick}
      />
    </div>
  );
}