// Numbered JPEGs and sound.wav to an H.264 + AAC MP4 that X accepts. Used by render.mjs
import AVFoundation
import CoreImage

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let output = URL(fileURLWithPath: CommandLine.arguments[2])
let fps: Int32 = 60
let (width, height) = (1920, 1080)
let frames = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
  .filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }

try? FileManager.default.removeItem(at: output)
let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let colour = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]
let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height, AVVideoColorPropertiesKey: colour,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 9_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 120, AVVideoExpectedSourceFrameRateKey: fps],
])
let pixels = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
])
let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 192_000])
writer.add(video)
writer.add(audio)

let sound = AVURLAsset(url: folder.appendingPathComponent("sound.wav"))
let reader = try AVAssetReader(asset: sound)
let samples = AVAssetReaderTrackOutput(track: try await sound.loadTracks(withMediaType: .audio)[0], outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
reader.add(samples)
reader.startReading()

guard writer.startWriting() else { fatalError("\(writer.error!)") }
writer.startSession(atSourceTime: .zero)
let context = CIContext()
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
var (next, soundDone) = (0, false)
// Whichever track wants data gets it, so the two stay side by side in the file
while next < frames.count || !soundDone {
  if writer.status == .failed { fatalError("\(writer.error!)") }
  var idle = true
  if next < frames.count, video.isReadyForMoreMediaData {
    idle = false
    try autoreleasepool {
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pixels.pixelBufferPool!, &buffer)
      guard let image = CIImage(data: try Data(contentsOf: frames[next])) else { fatalError("unreadable \(frames[next].lastPathComponent)") }
      context.render(image, to: buffer!, bounds: CGRect(x: 0, y: 0, width: width, height: height), colorSpace: sRGB)
      if !pixels.append(buffer!, withPresentationTime: CMTime(value: Int64(next), timescale: fps)) { fatalError("\(writer.error!)") }
    }
    next += 1
    if next == frames.count { video.markAsFinished() }
  }
  if !soundDone, audio.isReadyForMoreMediaData {
    idle = false
    if let s = samples.copyNextSampleBuffer() { audio.append(s) } else { audio.markAsFinished(); soundDone = true }
  }
  if idle { usleep(2000) }
}
await writer.finishWriting()
if writer.status != .completed { fatalError("\(String(describing: writer.error))") }
print("\(output.path): \(frames.count) frames")
