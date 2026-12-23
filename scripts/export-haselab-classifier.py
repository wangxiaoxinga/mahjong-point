import argparse
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

import onnx
import torch
from torchvision.models import resnet50


CHECKPOINT_SHA256 = '9137340ef518e33bfbe9893b0bfb69871465bed54103693d1f8a8408f7a3da19'
CLASSES = ('0m,0p,0s,0z,1m,1p,1s,1z,2m,2p,2s,2z,3m,3p,3s,3z,'
           '4m,4p,4s,4z,5m,5p,5s,5z,6m,6p,6s,6z,7m,7p,7s,7z,8m,8p,8s,9m,9p,9s,back')


def main():
    parser = argparse.ArgumentParser(description='Export the tested HaseLab ResNet-50 checkpoint for the photo API.')
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()

    with args.checkpoint.open('rb') as checkpoint:
        if hashlib.file_digest(checkpoint, 'sha256').hexdigest() != CHECKPOINT_SHA256:
            parser.error('Checkpoint SHA-256 does not match the tested HaseLab version.')
        checkpoint.seek(0)
        weights = torch.load(checkpoint, map_location='cpu', weights_only=True)

    labels = CLASSES.split(',')
    if list(weights['classes']) != labels or weights['image_size'] != 224:
        parser.error('Unexpected model class order or image size.')
    torch.set_num_threads(4)
    classifier = resnet50(weights=None, num_classes=len(labels))
    classifier.load_state_dict(weights['model'])
    classifier.eval()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as directory:
        exported = Path(directory) / 'classifier.onnx'
        torch.onnx.export(
            classifier, torch.zeros(1, 3, 224, 224), str(exported), dynamo=False,
            opset_version=17, input_names=['faces'], output_names=['logits'],
            dynamic_axes={'faces': {0: 'batch'}, 'logits': {0: 'batch'}},
        )
        model = onnx.load(exported)
        onnx.helper.set_model_props(model, {'mahjong.classes': CLASSES, 'mahjong.checkpoint.sha256': CHECKPOINT_SHA256})
        onnx.checker.check_model(model)
        onnx.save_model(model, exported)
        exported.replace(args.output)
    print(args.output)


if __name__ == '__main__':
    main()
