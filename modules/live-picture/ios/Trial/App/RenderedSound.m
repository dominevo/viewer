// What really leaves the trial's sound renderer: a processing tap on every output queue the process starts. A frame that
// was given to the renderer and a frame that was played are not the same thing. Its own library, because only a library
// that is loaded with the app can stand in front of the system's function. No part of the app.
#import <AudioToolbox/AudioToolbox.h>
#include <math.h>
#include <pthread.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static AudioQueueRef tapped[64];
static int tappedCount;
static double rate = 1, samples, zeroSamples, zeroRun, longestZeroRun;
static long holes;

static void heard(void *me, AudioQueueProcessingTapRef tap, UInt32 wanted, AudioTimeStamp *at, AudioQueueProcessingTapFlags *flags, UInt32 *got, AudioBufferList *list) {
  if (AudioQueueProcessingTapGetSourceAudio(tap, wanted, at, flags, got, list) != noErr || list->mNumberBuffers == 0) return;
  const float *values = list->mBuffers[0].mData;
  const int channels = list->mBuffers[0].mNumberChannels;
  pthread_mutex_lock(&lock);
  for (UInt32 frame = 0; frame < wanted; frame += 1) {
    samples += 1;
    if (fabsf(values[frame * channels]) < 1e-4f) {
      zeroSamples += 1;
      zeroRun += 1;
      if (zeroRun > longestZeroRun) longestZeroRun = zeroRun;
      // 5 ms: a tone crosses zero for a sample or two.
      if (zeroRun == floor(rate / 200)) holes += 1;
    } else zeroRun = 0;
  }
  pthread_mutex_unlock(&lock);
}

static OSStatus started(AudioQueueRef queue, const AudioTimeStamp *at) {
  pthread_mutex_lock(&lock);
  int known = tappedCount >= 64;
  for (int index = 0; index < tappedCount; index += 1) known |= tapped[index] == queue;
  if (!known) tapped[tappedCount++] = queue;
  pthread_mutex_unlock(&lock);
  if (!known) {
    UInt32 most = 0;
    AudioStreamBasicDescription format = {0};
    AudioQueueProcessingTapRef tap = NULL;
    if (AudioQueueProcessingTapNew(queue, heard, NULL, kAudioQueueProcessingTap_PostEffects, &most, &format, &tap) == noErr && format.mSampleRate > 0) rate = format.mSampleRate;
  }
  return AudioQueueStart(queue, at);
}

__attribute__((used, section("__DATA,__interpose"))) static struct { const void *ours, *theirs; } instead[] = {{(const void *)started, (const void *)AudioQueueStart}};

/// Since the last question, in ms: played, silent in it, the longest silence, and how many silences there were.
void trialRenderedSound(double *playedMs, double *silentMs, double *longestMs, long *holeCount) {
  pthread_mutex_lock(&lock);
  *playedMs = samples * 1000 / rate;
  *silentMs = zeroSamples * 1000 / rate;
  *longestMs = longestZeroRun * 1000 / rate;
  *holeCount = holes;
  samples = zeroSamples = zeroRun = longestZeroRun = 0;
  holes = 0;
  pthread_mutex_unlock(&lock);
}
