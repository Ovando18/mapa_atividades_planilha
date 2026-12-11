# Áreas de Fiscalização – Campo Grande/MS (versão com planilha)

Site estático (sem servidor, sem build). Carrega uma planilha (.xlsx, .xls, .csv, .ods), coloca os pontos no mapa das 14 áreas
e permite baixar uma planilha com a **Área** e o **Fiscal responsável** de cada linha.

## Como usar
1. **Carregar planilha** – o site tenta reconhecer as colunas; confirme e clique em *Processar*.
   - Coordenadas: colunas de latitude e longitude (ou uma coluna "-20.46, -54.62").
   - Endereço: coluna de endereço (+ número e bairro, se houver). A localização é feita pelo OpenStreetMap, ~1 endereço/segundo.
2. **Baixar planilha com áreas** (.xlsx ou .csv) – acrescenta Latitude, Longitude, Área, Fiscal responsável, Situação e Precisão.
3. **Limpar dados** – apaga a planilha e os pontos para carregar outra.

Os dados da planilha **não saem do navegador** (só os endereços são enviados ao OpenStreetMap para localizar).

## Trocar o fiscal de uma área
Edite `data/areas.js` (campo `fiscal` de cada área) e publique de novo.

## Arquivos
- `index.html`, `style.css`, `app.js` – o site
- `data/areas.js` – polígonos das 14 áreas (gerados dos KMLs) e fiscais
- `vendor/` – Leaflet 1.9.4 e SheetJS 0.18.5 (cópias locais, o site não depende de CDN)
