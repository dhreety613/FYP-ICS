import React from "react";
import { createRoot } from "react-dom/client";
import "reactflow/dist/style.css";
import "uplot/dist/uPlot.min.css";
import "./style.css";
import App from "./App";
createRoot(document.getElementById("root")!).render(<App />);
