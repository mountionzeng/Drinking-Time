"""Offline region proposals and reviewed palette edits. JSON in/out; no network."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import struct

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TRANSFORMERS_OFFLINE'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'

import numpy as np
from PIL import Image, PngImagePlugin
from scipy.ndimage import binary_closing, label

PROMPTS = ['tree foliage', 'paper airplane', 'clouds', 'buildings', 'ground', 'tree trunks', 'interface panel',
           'city wall', 'person', 'lamp', 'sky']
INDEX = {'forest': 0, 'plane': 1, 'cloud': 2, 'city': 3, 'wall': 7, 'person': 8, 'lamp': 9, 'sky': 10}


def forest_foliage_scope(image, mask, protected, objects):
    from selection import color_mask
    return mask & objects & ~protected & color_mask(image, (70, 265), .06)


def select(maps, index, threshold, area):
    other = [i for i in range(len(PROMPTS)) if i != index]
    score = maps[index]
    mask = (score >= threshold) & (score > maps[other].max(axis=0) + .015)
    mask = binary_closing(mask, iterations=1)
    components, _ = label(mask)
    counts = np.bincount(components.ravel()); counts[0] = 0
    mask = counts[components] >= max(16, mask.size * .00002)
    h, w = mask.shape
    if area == 'left': mask[:, w // 2:] = False
    elif area == 'right': mask[:, :w // 2] = False
    elif area == 'top': mask[h // 2:] = False
    elif area == 'bottom': mask[:h // 2] = False
    protected = (maps[other].max(axis=0) > .4) & (maps[other].max(axis=0) > score + .08)
    mask &= ~protected
    # A handful of pixels is not a useful object proposal. Leave it unresolved.
    if mask.sum() < max(64, mask.size * .001):
        mask[:] = False
    return mask, protected, float(score[mask].sum() / mask.size)


def model_fingerprint(model_path):
    digest = hashlib.sha256(b'clipseg-shared-vision-v1')
    digest.update(json.dumps(PROMPTS).encode())
    for name in ['model.safetensors', 'config.json', 'preprocessor_config.json',
                 'tokenizer_config.json', 'special_tokens_map.json', 'merges.txt', 'vocab.json']:
        digest.update(name.encode())
        with (model_path / name).open('rb') as source:
            for chunk in iter(lambda: source.read(4 * 1024 * 1024), b''):
                digest.update(chunk)
    return digest.hexdigest()


def shared_vision_logits(model, pixels, conditional):
    # The image encoder runs once, while the decoder retains one output per label.
    vision = model.clip.vision_model(pixel_values=pixels, output_hidden_states=True,
                                    interpolate_pos_encoding=True, return_dict=True)
    activations = [vision.hidden_states[i + 1].expand(len(conditional), -1, -1)
                   for i in model.extract_layers]
    return model.decoder(activations, conditional, return_dict=True).logits


def cached_maps(cache, key, shape, compute):
    file = cache / (key + '.npy')
    if file.is_file():
        try:
            maps = np.load(file, allow_pickle=False)
            if maps.shape == shape and maps.dtype == np.float32 and np.isfinite(maps).all():
                file.touch()
                return maps
        except (ValueError, OSError):
            pass
    maps = compute()
    with tempfile.NamedTemporaryFile(dir=cache, suffix='.tmp', delete=False) as temp:
        temp_path = Path(temp.name)
        try:
            np.save(temp, maps, allow_pickle=False)
            temp.flush()
            temp_path.replace(file)
        finally:
            temp_path.unlink(missing_ok=True)
    # Disposable private inference cache, bounded to 384 MiB.
    total = 0
    for old in sorted(cache.glob('*.npy'), key=lambda p: p.stat().st_mtime, reverse=True):
        total += old.stat().st_size
        if total > 384 * 1024 * 1024:
            old.unlink(missing_ok=True)
    return maps


def image_predictor(model_path):
    model = processor = None
    conditionals = {}
    def predict(image, prompts=PROMPTS):
        nonlocal model, processor
        import torch
        if model is None:
            from transformers import CLIPSegForImageSegmentation, CLIPSegProcessor
            torch.set_num_threads(4)
            processor = CLIPSegProcessor.from_pretrained(model_path, local_files_only=True)
            model = CLIPSegForImageSegmentation.from_pretrained(model_path, local_files_only=True, use_safetensors=True).eval()
        if tuple(prompts) not in conditionals:
            text = processor(text=prompts, padding=True, return_tensors='pt')
            with torch.inference_mode():
                conditionals[tuple(prompts)] = model.get_conditional_embeddings(batch_size=len(prompts), **text)
        conditional = conditionals[tuple(prompts)]
        with torch.inference_mode():
            pixels = processor(images=image, return_tensors='pt')['pixel_values']
            logits = shared_vision_logits(model, pixels, conditional)
            return torch.nn.functional.interpolate(logits[:, None], size=(image.height, image.width), mode='bilinear', align_corners=False).sigmoid()[:, 0].numpy()
    return predict


def locate_objects(request):
    from scipy.ndimage import find_objects
    from PIL import ImageOps
    prompts = request['prompts']
    if not 1 <= len(prompts) <= 8 or any(not isinstance(p, str) or not 1 <= len(p) <= 64 for p in prompts):
        raise ValueError('Invalid recognition targets')
    model_path = Path(request['modelPath'])
    source = Path(request['source'])
    cache = Path(request['cachePath'])
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    key = hashlib.sha256(json.dumps(['objects-v1', request['scope'], model_fingerprint(model_path),
                                    hashlib.sha256(source.read_bytes()).hexdigest(), prompts]).encode()).hexdigest()
    with Image.open(source) as original:
        if original.width * original.height > 32_000_000:
            raise ValueError('Image exceeds local recognition size limit')
        image = ImageOps.exif_transpose(original).convert('RGB')
    image.thumbnail((512, 512))
    width, height = image.size
    maps = cached_maps(cache, key, (len(prompts), height, width), lambda: image_predictor(model_path)(image, prompts))
    results = []
    for score in maps:
        labels, _ = label(score >= .45)
        boxes = []
        for index, bounds in enumerate(find_objects(labels), start=1):
            if bounds is None:
                continue
            region = labels[bounds] == index
            area = int(region.sum())
            if area < max(16, score.size * .001) or score[bounds][region].max() < .55:
                continue
            y, x = bounds
            boxes.append((area, [x.start / width, y.start / height, x.stop / width, y.stop / height]))
        results.append([box for _, box in sorted(boxes, reverse=True)[:3]])
    return results


def inspect(request):
    model_path = Path(request['modelPath'])
    if not (model_path / 'model.safetensors').is_file():
        raise ValueError('Local recognition model is not installed; no paid fallback was submitted')
    cache = Path(request['cachePath'])
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    fingerprint = model_fingerprint(model_path)
    predict = image_predictor(model_path)
    prompts = list(PROMPTS)
    for task in request['tasks']:
        if task['target'] not in INDEX and task.get('prompt') and task['prompt'] not in prompts:
            prompts.append(task['prompt'])
    maps_by_id, images_by_id, keys_by_id = {}, {}, {}
    for frame in request['frames']:
        image = Image.open(frame['path']).convert('RGB')
        key = hashlib.sha256((fingerprint + hashlib.sha256(Path(frame['path']).read_bytes()).hexdigest()).encode()).hexdigest()
        images_by_id[frame['imageId']], keys_by_id[frame['imageId']] = image, key
        maps_by_id[frame['imageId']] = cached_maps(cache, key, (len(prompts), image.height, image.width), lambda: predict(image, prompts))
    cloud_refiner = cloud_fingerprint = None
    if any(task['target'] == 'cloud' for task in request['tasks']):
        from cloud_regions import CloudBoundaryRefiner, boundary_fingerprint, tiled_maps, REVISION
        cloud_path = Path(request['cloudModelPath'])
        if not (cloud_path / 'model.safetensors').is_file():
            raise ValueError('Cloud boundary model is not installed; existing regions are retained')
        cloud_refiner, cloud_fingerprint = CloudBoundaryRefiner(cloud_path), boundary_fingerprint(cloud_path)
    def index_of(task):
        return INDEX[task['target']] if task['target'] in INDEX else prompts.index(task['prompt'])
    def proposed(frame, task):
        image_id = frame['imageId']
        if task['target'] != 'cloud':
            result = select(maps_by_id[image_id], index_of(task), task['threshold'], task['area'])
            if task['target'] != 'forest' or (result[0].any() and not task.get('forestTone')):
                return (*result, result[0])
            # Green-tone correction needs complete tree instances: a small nonempty
            # foliage patch does not prove the rest of the trees were recognized.
            # Retain the existing green-transfer path for previously reviewed edits.
            from tree_regions import refine_trees, PROMPTS as TREE_PROMPTS, REVISION as TREE_REVISION
            from cloud_regions import boundary_fingerprint
            image, key = images_by_id[image_id], keys_by_id[image_id]
            model_path = Path(request['cloudModelPath'])
            tree_key = hashlib.sha256((key + TREE_REVISION).encode()).hexdigest()
            maps = cached_maps(cache, tree_key, (2, image.height, image.width), lambda: predict(image, TREE_PROMPTS))
            boundary_key = hashlib.sha256((tree_key + boundary_fingerprint(model_path) + str(task['threshold']) + str(task.get('greenEdit', False))).encode()).hexdigest()
            refined = cached_maps(cache, boundary_key, (3, image.height, image.width), lambda: refine_trees(image, maps, task['threshold'], model_path, task.get('greenEdit', False)))
            mask, protected, objects = refined.astype(bool)
            if task.get('forestTone') in ('harmonize_green', 'harmonize_green_less_blue'):
                # SAM tree instances can include trunks or a nearby airplane.
                # Keep the shared semantic protections and show only the same
                # foliage pixels that the actual color operation may change.
                protected |= result[1]
                objects &= ~protected
                mask = forest_foliage_scope(image, mask, protected, objects)
            height, width = mask.shape
            if task['area'] == 'left': mask[:, width//2:] = False
            elif task['area'] == 'right': mask[:, :width//2] = False
            elif task['area'] == 'top': mask[height//2:] = False
            elif task['area'] == 'bottom': mask[:height//2] = False
            return mask, protected, float(maps[0][mask].sum() / mask.size), objects
        image, key = images_by_id[image_id], keys_by_id[image_id]
        tiles_key = hashlib.sha256((key + REVISION + ':tiles').encode()).hexdigest()
        maps = cached_maps(cache, tiles_key, (len(PROMPTS), image.height, image.width), lambda: tiled_maps(image, predict))
        boundary_key = hashlib.sha256((tiles_key + cloud_fingerprint + str(task['threshold'])).encode()).hexdigest()
        result = cached_maps(cache, boundary_key, (2, image.height, image.width), lambda: cloud_refiner.refine(image, maps, task['threshold']))
        mask, protected = result.astype(bool)
        height, width = mask.shape
        if task['area'] == 'left': mask[:, width // 2:] = False
        elif task['area'] == 'right': mask[:, :width // 2] = False
        elif task['area'] == 'top': mask[height // 2:] = False
        elif task['area'] == 'bottom': mask[:height // 2] = False
        return mask, protected, float(maps[2][mask].sum() / mask.size), mask
    output = []
    for task in request['tasks']:
        frames = [f for f in request['frames'] if (f['imageId'] == task['imageId'] if task.get('imageId') else f['imageId'] in task.get('allowedImageIds', [r['imageId'] for r in request['frames']]))]
        candidates = [(f, proposed(f, task)) for f in frames]
        frame, (mask, protected, score, objects) = max(candidates, key=lambda pair: pair[1][2])
        rgb = np.asarray(Image.open(frame['path']).convert('RGB'))
        overlay = rgb.copy()
        overlay[mask] = np.rint(rgb[mask] * .55 + np.array([232, 60, 144]) * .45).astype(np.uint8)
        slug = task['target'] if task['target'] in INDEX else 'custom-' + hashlib.sha256(str(task.get('prompt', '')).encode()).hexdigest()[:8]
        stem = Path(request['output']) / slug
        mask_path, protect_path, overlay_path = [str(stem) + suffix for suffix in ['-mask.png', '-protected.png', '-overlay.png']]
        Image.fromarray(mask.astype(np.uint8) * 255).save(mask_path)
        Image.fromarray(protected.astype(np.uint8) * 255).save(protect_path)
        Image.fromarray(overlay).save(overlay_path)
        object_path = str(stem) + '-objects.png'
        Image.fromarray(objects.astype(np.uint8) * 255).save(object_path)
        output.append({'target': task['target'], 'imageId': frame['imageId'], 'maskPath': mask_path, 'objectPath': object_path,
                       'protectedPath': protect_path, 'overlayPath': overlay_path, 'selectedPixels': int(mask.sum())})
    return output


def recolor(request):
    from edge_transfer import transfer_edges
    from scene_palette import fit_palette, soften_forest_green
    from selection import color_mask
    from recolor_selection import linear_rgb, XYZ
    original = Image.open(request['source'])
    rgb = np.asarray(original.convert('RGB'))
    mask = np.asarray(Image.open(request['mask']).convert('L')) > 0
    protected = np.asarray(Image.open(request['protected']).convert('L')) > 0
    objects = np.asarray(Image.open(request.get('objects', request['mask'])).convert('L')) > 0
    if any(part.shape != rgb.shape[:2] for part in [mask, protected, objects]) or (mask & ~objects).any():
        raise ValueError('Edit scope must belong to matching original-size object masks')
    reference=request.get('reference')
    palette={}
    if reference:
        palette={
            'reference_rgb':np.asarray(Image.open(reference['source']).convert('RGB')),
            'reference_objects':np.asarray(Image.open(reference['objects']).convert('L'))>0,
            'reference_protected':np.asarray(Image.open(reference['protection']).convert('L'))>0,
            'reference_mask':np.asarray(Image.open(reference['mask']).convert('L'))>0,
        }
    tone=request.get('tone')
    if tone in ('harmonize_green', 'harmonize_green_less_blue') or (tone=='reduce_green_flatness' and reference):
        # Harmonize all selected foliage with the scene's green family (or the
        # explicitly approved reference), not only the original blue pixels.
        # Inherit the final corrected palette, not another relative reduction.
        # A new frame may still have blue trees; trunks and neutral pixels are
        # excluded even when the confirmed object mask contains the whole tree.
        foliage=forest_foliage_scope(Image.fromarray(rgb),mask,protected,objects)
        model, _ = fit_palette(rgb, objects, protected, source_mask=foliage, **palette)
        result, _ = transfer_edges(rgb, objects, foliage, protected, model, radius=2, minimum_shadow_strength=.75 if tone == 'harmonize_green_less_blue' else .4)
    elif tone=='reduce_green_flatness':
        result=soften_forest_green(rgb,mask,protected,objects)
    elif tone is None:
        # Recognition may return the entire tree, including existing green and
        # warm trunks. “Turn the blue foliage green” must not remap those colors.
        foliage=mask&color_mask(Image.fromarray(rgb),(175,265),.08)
        model, _ = fit_palette(rgb, objects, protected, source_mask=foliage, **palette)
        result, _ = transfer_edges(rgb, objects, foliage, protected, model, radius=2, minimum_shadow_strength=.4)
    else:
        raise ValueError('Unsupported forest tone correction')
    result[~mask] = rgb[~mask]; result[protected] = rgb[protected]
    changed = np.any(result != rgb, axis=-1)
    luminance = np.abs(np.einsum('...j,j->...', linear_rgb(result) - linear_rgb(rgb), XYZ[1]))
    if changed.sum() < max(16, mask.sum() * .01):
        raise ValueError('Color change is too small; no successful candidate delivered')
    if luminance.max() > .0045 or changed[~mask].any() or changed[protected].any():
        raise ValueError('Protected pixels or luminance validation failed')
    path = str(Path(request['output']) / 'candidate.png')
    # Keep the source's color interpretation as well as its stored RGB values.
    # Dropping gAMA/cHRM can visibly change untouched pixels in browsers.
    color_info = PngImagePlugin.PngInfo()
    if 'gamma' in original.info:
        color_info.add(b'gAMA', struct.pack('>I', round(original.info['gamma'] * 100000)))
    if 'chromaticity' in original.info:
        color_info.add(b'cHRM', struct.pack('>8I', *(round(value * 100000) for value in original.info['chromaticity'])))
    if 'srgb' in original.info:
        color_info.add(b'sRGB', bytes([original.info['srgb']]))
    Image.fromarray(result).save(path, pnginfo=color_info, icc_profile=original.info.get('icc_profile'))
    return {'path': path, 'changedPixels': int(changed.sum()), 'outsideChangedPixels': 0, 'maxLuminanceDrift': float(luminance.max())}


if __name__ == '__main__':
    try:
        request = json.loads(sys.stdin.read())
        result = {'inspect': inspect, 'locate': locate_objects, 'recolor': recolor}[request['operation']](request)
        print(json.dumps({'result': result}))
    except Exception as error:
        print(json.dumps({'error': str(error)}))
        sys.exit(1)
