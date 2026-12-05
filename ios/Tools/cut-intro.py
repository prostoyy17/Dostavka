"""Trim the two simulator capture slates and restore the production timeline."""
import json
import statistics
import subprocess
import sys

source, target = sys.argv[1:]
frames = json.loads(subprocess.check_output([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_frames",
    "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", source
]))["frames"]
times = [float(frame["best_effort_timestamp_time"]) for frame in frames]
rgb = subprocess.check_output([
    "ffmpeg", "-v", "error", "-i", source, "-vf", "crop=64:64:iw/2:ih/2,scale=1:1:flags=area,format=rgb24,setpts=N/(60*TB)",
    "-fps_mode", "passthrough", "-f", "rawvideo", "-"
])
assert len(rgb) == 3 * len(times)
pixels = list(zip(rgb[0::3], rgb[1::3], rgb[2::3]))
print("Sample RGB values:", [(round(t,1),p) for t,p in zip(times[::50],pixels[::50])], flush=True)
green = [i for i, (r,g,b) in enumerate(pixels) if g > 135 and g > r + 75 and g > b + 50]
assert green, "Missing opening slate"
start = max(green) + 1
end = next(i for i in range(start, len(pixels))
           if pixels[i][0] > 170 and pixels[i][0] > pixels[i][1] + 85
           and pixels[i][2] > pixels[i][1] + 65)
scale = 5
duration = (times[end] - times[start]) / scale
assert 2.3 <= duration < 5, f"Unexpected intro duration: {duration}"
motion = [t for t in times[start:end] if 0.06 < (t-times[start])/scale < 1.85]
intervals = [(b-a)/scale for a,b in zip(motion,motion[1:])]
print(f"{duration:.3f}s; native motion samples {len(motion)}; "
      f"median {statistics.median(intervals)*1000:.1f}ms; longest {max(intervals)*1000:.1f}ms", flush=True)
assert len(motion) >= 90 and max(intervals) < .10, "Motion was undersampled; repeat capture"
subprocess.run([
    "ffmpeg", "-v", "error", "-y", "-i", source, "-vf",
    f"trim=start_frame={start}:end_frame={end},settb=AVTB,setpts=(PTS-STARTPTS)/{scale},fps=60,scale=900:-2:flags=lanczos",
    "-an", "-c:v", "libx264", "-crf", "16", "-preset", "fast", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", target
], check=True)
