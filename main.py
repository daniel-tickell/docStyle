from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import httpx
import asyncio
from pydantic import BaseModel

OLLAMA_BASE = "http://localhost:11434"


class TextRequest(BaseModel):
    text: str
    operation: str
    model: str = "llama3.1:8b"
    custom_prompt: str = ""


class ImageRequest(BaseModel):
    prompt: str
    width: int = 512
    height: int = 512
    steps: int = 4
    enhance_prompt: bool = True
    enhancement_model: str = "llama3.1:8b"


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield


app = FastAPI(title="DocStyle", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

OPERATION_PROMPTS = {
    "improve": (
        "Improve the writing quality of this text. Make it clearer, more professional,"
        " and engaging. Return ONLY the improved text with no explanation:\n\n{text}"
    ),
    "summarize": (
        "Write a concise summary of this text. Return ONLY the summary:\n\n{text}"
    ),
    "expand": (
        "Expand this text with more detail, context, and examples while staying on topic."
        " Return ONLY the expanded text:\n\n{text}"
    ),
    "rewrite": (
        "Rewrite this text in a fresh, compelling way while preserving all key information."
        " Return ONLY the rewritten text:\n\n{text}"
    ),
    "formal": (
        "Rewrite this text in formal, professional language."
        " Return ONLY the rewritten text:\n\n{text}"
    ),
    "casual": (
        "Rewrite this text in friendly, conversational language."
        " Return ONLY the rewritten text:\n\n{text}"
    ),
    "bullet": (
        "Convert this text into a clear bulleted list of key points."
        " Return ONLY the bullet points:\n\n{text}"
    ),
}

PROMPT_ENHANCE_TEMPLATE = (
    "Create a vivid, detailed Stable Diffusion image prompt based on this description: '{prompt}'."
    " Focus on visual elements, style, lighting, composition, and mood."
    " Return ONLY the enhanced prompt, no explanation."
)


@app.post("/api/ai/text")
async def ai_text(req: TextRequest):
    if req.operation == "custom":
        if not req.custom_prompt:
            raise HTTPException(status_code=400, detail="custom_prompt required for custom operation")
        prompt = req.custom_prompt.replace("{text}", req.text)
    else:
        template = OPERATION_PROMPTS.get(req.operation)
        if not template:
            raise HTTPException(status_code=400, detail=f"Unknown operation: {req.operation}")
        prompt = template.replace("{text}", req.text)

    try:
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(f"{OLLAMA_BASE}/api/generate", json={
                "model": req.model,
                "prompt": prompt,
                "stream": False,
            })
            resp.raise_for_status()
            data = resp.json()
            return {"result": data.get("response", "").strip()}
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Ollama request timed out")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/ai/image")
async def ai_image(req: ImageRequest):
    final_prompt = req.prompt

    if req.enhance_prompt and req.prompt.strip():
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                enhance_prompt = PROMPT_ENHANCE_TEMPLATE.replace("{prompt}", req.prompt)
                resp = await client.post(f"{OLLAMA_BASE}/api/generate", json={
                    "model": req.enhancement_model,
                    "prompt": enhance_prompt,
                    "stream": False,
                    "keep_alive": 0,  # unload from VRAM immediately so image gen has headroom
                })
                if resp.status_code == 200:
                    enhanced = resp.json().get("response", "").strip()
                    if enhanced:
                        final_prompt = enhanced
        except Exception:
            pass  # Fall back to original prompt
    else:
        # Enhancement skipped but an LLM may still be resident in VRAM from a
        # previous text operation — evict it so image gen has room.
        try:
            async with httpx.AsyncClient(timeout=5) as client:
                await client.post(f"{OLLAMA_BASE}/api/generate", json={
                    "model": req.enhancement_model,
                    "keep_alive": 0,
                })
        except Exception:
            pass

    try:
        from image_gen import generate_image
        img_data = await asyncio.get_event_loop().run_in_executor(
            None, generate_image, final_prompt, req.width, req.height, req.steps
        )
        return {"image": img_data, "prompt_used": final_prompt}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/models")
async def get_models():
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(f"{OLLAMA_BASE}/api/tags")
            return resp.json()
    except Exception as e:
        return {"models": [], "error": str(e)}


@app.get("/api/image-model-status")
async def image_model_status():
    try:
        from image_gen import get_model_status
        return get_model_status()
    except Exception as e:
        return {"loaded": False, "loading": False, "error": str(e)}


app.mount("/", StaticFiles(directory="static", html=True), name="static")
