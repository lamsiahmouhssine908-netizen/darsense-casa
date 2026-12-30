# HomeInspector — ModelArts & MindSpore Lite Vision Pipeline

This module trains and quantizes the 360° wall defect classifier (`humidity_halo`, `mold_patch`, `saltpeter_efflorescence`, `wall_fissure`) on **Huawei Cloud ModelArts** and exports a lightweight **MindSpore Lite (`.ms`)** / **ONNX** artifact for `<120 ms` offline inference on mobile devices.

```bash
# Run on Huawei Cloud ModelArts Training Job (Ascend / GPU)
python ai/modelarts_train_wall_cv.py --data_url obs://homeinspector-media-casablanca/dataset --epochs 25

# Convert exported MindIR to quantized MindSpore Lite (.ms)
converter_lite --fmk=MINDIR --modelFile=output_model/homeinspector_wall_cv.mindir --outputFile=homeinspector_wall_cv --quantType=WeightQuant
```
