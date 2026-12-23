# Third-party notices

## @kobalab/majiang-core 1.4.1

Project: https://github.com/kobalab/majiang-core

Author: Satoshi Kobayashi

The package is consumed as an exact-version npm dependency, without modifying its source. The application adapter handles physical tile validation, options, Chinese labels and payment presentation. Responsibility payment is explicitly disabled because caller provenance is not entered.

MIT License

Copyright (c) 2021 Satoshi Kobayashi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## React, React DOM and Scheduler

These packages retain their respective MIT licenses in `node_modules/<package>/LICENSE`. The build script embeds each complete license in `dist/index.html` so it accompanies the single-file distribution.

## Tile artwork

The 37 PNGs in `src/assets/tiles` match files from [lietxia/mahjong_graphic](https://github.com/lietxia/mahjong_graphic) (verified against upstream tree `3e275804ff58325306710bef3a7406860444bc6a`). The upstream repository credits [I.Mahjong](https://github.com/SyaoranHinata/I.Mahjong) for some glyphs. The original [M+ terms](licenses/mahjong_graphic.txt) accompany these images and the portable HTML.

## Exercise data

`src/practiceBank.json` and `src/discardBank.json` contain selected positions from four-player riichi mahjong games. This is an independent project. The MIT license in this repository covers original software code. It does not grant a separate license to the exercise datasets, the original game records, trademarks or model weights. Check that your intended use is covered before republishing or replacing any of these assets. The raw archives, player information and full game histories are not included.

## Optional photo recognition

The default application does not download or package model weights. The optional server runs ONNX Runtime Java 1.27.0 ([MIT](https://github.com/microsoft/onnxruntime/blob/main/LICENSE)). The JAR carries its dependency notices.

- [Mahjong-YOLO nano detector](https://github.com/nikmomo/Mahjong-YOLO). The repository has a MIT license, while the referenced detector metadata identifies AGPL-3.0. Review [Ultralytics licensing](https://www.ultralytics.com/license) and applicable terms before enabling, distributing or hosting this integration.
- [HaseLab classifier](https://huggingface.co/HaseLab/mahjong-models). A conversion script is provided. Confirm your rights with the publisher for the intended use of the weights, including converted copies.

See [local configuration](backend/deploy/photo-model-deploy.md). The other server libraries retain their respective licenses. Review dependency notices before distributing a bundled server.
