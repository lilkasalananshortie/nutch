import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import CustomizeApp from "./CustomizeApp";

const customize = new URLSearchParams(window.location.search).get("view") === "customize";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {customize ? <CustomizeApp /> : <App />}
  </React.StrictMode>,
);
