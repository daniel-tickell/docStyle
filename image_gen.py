import os
import torch
import base64
import io

# Reduce CUDA memory fragmentation before torch initialises
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

_pipe = None
_status = {"loaded": False, "loading": False, "error": None, "model": "stabilityai/sdxl-turbo"}

MODEL_ID = "stabilityai/sdxl-turbo"


def get_model_status():
    return dict(_status)


def _free_cuda():
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.ipc_collect()


def get_pipeline():
    global _pipe, _status

    if _pipe is not None:
        return _pipe

    _status["loading"] = True
    _status["error"] = None

    try:
        from diffusers import AutoPipelineForText2Image

        use_cuda = torch.cuda.is_available()
        dtype = torch.float16 if use_cuda else torch.float32

        print(f"[DocStyle] Loading {MODEL_ID} (dtype={dtype}, cpu_offload={use_cuda})...")
        _free_cuda()

        pipe = AutoPipelineForText2Image.from_pretrained(
            MODEL_ID,
            torch_dtype=dtype,
            variant="fp16" if use_cuda else None,
        )

        if use_cuda:
            # Keep model in CPU RAM; stream each sub-component to GPU only during
            # its forward pass, then move it back.  Peak VRAM ~2-3 GB vs ~6 GB
            # for a full .to("cuda") load — essential when an LLM shares the GPU.
            pipe.enable_model_cpu_offload()
            pipe.enable_vae_slicing()
        else:
            pipe = pipe.to("cpu")

        _pipe = pipe
        _status["loaded"] = True
        _status["loading"] = False
        print("[DocStyle] Image generation model ready.")
        return _pipe

    except Exception as e:
        _pipe = None
        _status["loading"] = False
        _status["error"] = str(e)
        _free_cuda()
        raise RuntimeError(f"Failed to load image model: {e}") from e


def generate_image(prompt: str, width: int = 512, height: int = 512, steps: int = 4) -> str:
    global _pipe
    pipeline = get_pipeline()

    try:
        result = pipeline(
            prompt=prompt,
            num_inference_steps=max(1, min(steps, 8)),
            guidance_scale=0.0,
            width=min(max(width, 256), 1024),
            height=min(max(height, 256), 1024),
        )
    except torch.cuda.OutOfMemoryError as e:
        # Reset so the next request triggers a fresh load attempt
        _pipe = None
        _status["loaded"] = False
        _free_cuda()
        raise RuntimeError(
            "GPU out of memory during generation. The model has been reset — "
            "try again, or close other GPU processes to free VRAM."
        ) from e

    image = result.images[0]
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    return f"data:image/png;base64,{b64}"
