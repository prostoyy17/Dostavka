"""Trim the two simulator capture slates and restore the production timeline."""
import bisect
import json
import statistics
import subprocess
import sys

source, target = sys.argv[1:]
frames = json.loads(subprocess.check_output([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_frames",
    "-show_entries", "frame=pts_time", "-of", "json", source
]))["frames"]
times = [float(frame["pts_time"]) for frame in frames]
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
# simctl can write long still frames. FFmpeg's estimated timestamps may jump
# backwards around them. Use the recorded presentation times and decoded frame order.
assert all(a <= b for a,b in zip(times[start:end-1],times[start+1:end]))
width = 900
stream = json.loads(subprocess.check_output([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
    "stream=width,height", "-of", "json", source
]))["streams"][0]
height = 2 * round(width * stream["height"] / stream["width"] / 2)
size = width * height * 3 // 2
selected = [bisect.bisect_right(times, times[start] + n * scale / 60, start, end) - 1
            for n in range(round(duration * 60))]
with subprocess.Popen([
    "ffmpeg", "-v", "error", "-i", source, "-vf",
    f"trim=start_frame={start}:end_frame={end},scale={width}:{height}:flags=lanczos,setpts=N/(60*TB)",
    "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-f", "rawvideo", "-"
], stdout=subprocess.PIPE) as decoder, subprocess.Popen([
    "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pixel_format", "yuv420p",
    "-video_size", f"{width}x{height}", "-framerate", "60", "-i", "-", "-an",
    "-c:v", "libx264", "-crf", "16", "-preset", "fast", "-movflags", "+faststart", target
], stdin=subprocess.PIPE) as encoder:
    for i in range(start,end):
        frame = decoder.stdout.read(size)
        if len(frame) != size:
            raise RuntimeError("Incomplete simulator frame")
        for _ in range(selected.count(i)):
            encoder.stdin.write(frame)
    encoder.stdin.close()
    if decoder.wait() or encoder.wait():
        raise RuntimeError("Video export failed")
