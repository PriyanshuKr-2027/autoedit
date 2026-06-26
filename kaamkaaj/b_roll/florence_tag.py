import sys, json, torch
from transformers import AutoProcessor, AutoModelForCausalLM
from PIL import Image

MODEL_ID = "microsoft/Florence-2-base"  # 0.23B — use -large for better quality if GPU available

def main():
    image_path = sys.argv[1]
    task = "DETAILED_CAPTION"
    for i, arg in enumerate(sys.argv):
        if arg == "--task": task = sys.argv[i+1]

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = AutoModelForCausalLM.from_pretrained(MODEL_ID, trust_remote_code=True, torch_dtype=torch.float16 if device=="cuda" else torch.float32).to(device)
    processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)

    image = Image.open(image_path)
    prompt = f"<{task}>"
    inputs = processor(text=prompt, images=image, return_tensors="pt").to(device)

    generated_ids = model.generate(**inputs, max_new_tokens=256, num_beams=3)
    generated_text = processor.batch_decode(generated_ids, skip_special_tokens=False)[0]
    parsed = processor.post_process_generation(generated_text, task=f"<{task}>", image_size=image.size)

    print(json.dumps(parsed))

if __name__ == "__main__":
    main()
