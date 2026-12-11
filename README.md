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

## Rodízio dos fiscais
As áreas rodam a cada 3 meses, em sentido horário: o fiscal da área N vai para a N+1 (o da 14 vai para a 1).
As trocas valem nas datas de `data/rodizio.js` (01/01, 01/04, 01/07 e 01/10 de 2027) e o site aplica sozinho, pela data de hoje.
Há um seletor "Rodízio" para ver qualquer período, e a planilha baixada traz a coluna *Vigência do rodízio*.

- `data/areas.js` guarda a **distribuição atual** (campo `fiscal`), que é o ponto de partida do rodízio.
- Para incluir novas trocas, acrescente datas em `data/rodizio.js`.
- Para mudar quem está em cada área (fora do rodízio), edite `fiscal` em `data/areas.js`.

## Arquivos
- `index.html`, `style.css`, `app.js` – o site
- `data/areas.js` – polígonos das 14 áreas (gerados dos KMLs) e fiscais
- `vendor/` – Leaflet 1.9.4 e SheetJS 0.18.5 (cópias locais, o site não depende de CDN)
