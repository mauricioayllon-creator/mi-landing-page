import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  // Las direcciones del panel viejo (retirado el 23/12/2026) llevan al nuevo.
  async redirects() {
    return [
      { source: "/admin", destination: "/panel", permanent: false },
      { source: "/tu-panel", destination: "/panel", permanent: false },
      { source: "/panel/:viejo(admin|caja|equipo|editor|pulso).html", destination: "/panel", permanent: false },
    ];
  },
  // /panel es «Mis clientes», cifrado. Lo arma herramientas/panel/publicar.mjs del 2do Cerebro: no se edita aquí.
  async rewrites() {
    return {
      afterFiles: [
        { source: "/panel", destination: "/panel/index.html" },
        { source: "/panel/", destination: "/panel/index.html" },
        // Calculadora de Oferta (herramientas/calculadora-oferta → public/calculadora)
        { source: "/calculadora", destination: "/calculadora/index.html" },
        { source: "/calculadora/", destination: "/calculadora/index.html" },
        // Calculadora de Pauta (public/calculadora-pauta): si conviene pautar, cuánto y qué arreglar primero
        { source: "/calculadora-pauta", destination: "/calculadora-pauta/index.html" },
        { source: "/calculadora-pauta/", destination: "/calculadora-pauta/index.html" },
        // Paneles por cliente (public/clientes/<cliente>/index.html), p. ej. /clientes/domix
        { source: "/clientes/:cliente", destination: "/clientes/:cliente/index.html" },
        { source: "/clientes/:cliente/", destination: "/clientes/:cliente/index.html" },
      ],
    };
  },
};

export default nextConfig;
