import {
  CameraStreamingDelegate,
  PrepareStreamCallback,
  PrepareStreamRequest,
  PrepareStreamResponse,
  SnapshotRequest,
  SnapshotRequestCallback,
  StartStreamRequest,
  StreamRequestCallback,
  StreamRequestTypes,
  StreamingRequest,
  Logger,
  PlatformAccessory,
} from 'homebridge';
import { spawn } from 'child_process';
import { TeslaSentryCamerasPlatform } from './index';
import { TeslaAPI } from './TeslaAPI';
import WebSocket from 'ws';
import * as fs from 'fs';
import * as path from 'path';

export class StreamController implements CameraStreamingDelegate {
  private sessions: Map<string, any> = new Map();
  private teslaAPI: TeslaAPI;
  private ffmpegProcesses: Map<string, any> = new Map();

  constructor(
    private readonly platform: TeslaSentryCamerasPlatform,
    private readonly accessory: PlatformAccessory,
    private readonly vehicleId: string,
    private readonly cameraName: string,
    private readonly log: Logger,
  ) {
    this.teslaAPI = new TeslaAPI(
      platform.config.clientId,
      platform.config.clientSecret,
      platform.config.refreshToken,
      log
    );
  }

  handleSnapshotRequest(request: SnapshotRequest, callback: SnapshotRequestCallback): void {
    this.log.debug('Snapshot requested for', this.cameraName);
    
    // Return a placeholder image for now
    const placeholderPath = path.join(__dirname, '../assets/tesla-camera-placeholder.jpg');
    
    if (fs.existsSync(placeholderPath)) {
      const snapshot = fs.readFileSync(placeholderPath);
      callback(undefined, snapshot);
    } else {
      // Create a simple placeholder image with ffmpeg
      const ffmpeg = spawn('ffmpeg', [
        '-f', 'lavfi',
        '-i', 'color=c=black:s=' + request.width + 'x' + request.height,
        '-vframes', '1',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-'
      ], { env: process.env });
      
      const snapshotData: Buffer[] = [];
      
      ffmpeg.stdout.on('data', (data) => {
        snapshotData.push(data);
      });
      
      ffmpeg.on('close', () => {
        callback(undefined, Buffer.concat(snapshotData));
      });
    }
  }

  prepareStream(request: PrepareStreamRequest, callback: PrepareStreamCallback): void {
    this.log.debug('Prepare stream for', this.cameraName);
    
    const sessionId = request.sessionID;
    const targetAddress = request.targetAddress;
    
    const response: PrepareStreamResponse = {
      address: targetAddress,
      video: {
        port: request.video.port,
        srtp_key: request.video.srtp_key,
        srtp_salt: request.video.srtp_salt,
        ssrc: request.video.ssrc,
      },
      audio: {
        port: request.audio.port,
        srtp_key: request.audio.srtp_key,
        srtp_salt: request.audio.srtp_salt,
        ssrc: request.audio.ssrc,
      },
    };
    
    this.sessions.set(sessionId, {
      targetAddress: targetAddress,
      video: request.video,
      audio: request.audio,
    });
    
    callback(undefined, response);
  }

  async handleStreamRequest(request: StreamingRequest, callback: StreamRequestCallback): Promise<void> {
    const sessionId = request.sessionID;
    
    switch (request.type) {
      case StreamRequestTypes.START:
        this.log.info('Starting stream for', this.cameraName);
        await this.startStream(request as StartStreamRequest, callback);
        break;
      case StreamRequestTypes.RECONFIGURE:
        this.log.debug('Reconfigure stream for', this.cameraName);
        callback();
        break;
      case StreamRequestTypes.STOP:
        this.log.info('Stopping stream for', this.cameraName);
        this.stopStream(sessionId);
        callback();
        break;
    }
  }

  private async startStream(request: StartStreamRequest, callback: StreamRequestCallback): Promise<void> {
    const sessionId = request.sessionID;
    const session = this.sessions.get(sessionId);
    
    if (!session) {
      this.log.error('Session not found');
      callback(new Error('Session not found'));
      return;
    }

    try {
      // Wake the vehicle first
      await this.teslaAPI.wakeVehicle(this.vehicleId);
      
      // Try to get camera stream URL
      const streamUrl = await this.teslaAPI.getCameraStream(this.vehicleId, this.cameraName.toLowerCase().replace(' ', '_'));
      
      if (streamUrl) {
        if (streamUrl.startsWith('wss://') || streamUrl.startsWith('ws://')) {
          // Handle WebSocket stream
          await this.handleWebSocketStream(streamUrl, request, session);
        } else if (streamUrl.startsWith('rtsp://')) {
          // Handle RTSP stream
          await this.handleRTSPStream(streamUrl, request, session);
        } else if (streamUrl.startsWith('http')) {
          // Handle HTTP stream (HLS/DASH/MJPEG)
          await this.handleHTTPStream(streamUrl, request, session);
        }
      } else {
        // Fallback: try common stream formats
        await this.tryCommonStreamFormats(request, session);
      }
      
      callback();
    } catch (error) {
      this.log.error('Failed to start stream:', error);
      // Start a test pattern as fallback
      this.startTestPattern(request, session);
      callback();
    }
  }

  private async handleWebSocketStream(wsUrl: string, request: StartStreamRequest, session: any): Promise<void> {
    const ws = new WebSocket(wsUrl, {
      headers: {
        'Authorization': `Bearer ${this.platform.config.accessToken}`,
      },
    });

    const ffmpegArgs = [
      '-re',
      '-f', 'h264',
      '-i', 'pipe:0',
      '-map', '0:0',
      '-vcodec', 'copy',
      '-pix_fmt', 'yuv420p',
      '-r', request.video.fps.toString(),
      '-f', 'rawvideo',
      '-tune', 'zerolatency',
      '-payload_type', request.video.pt.toString(),
      '-ssrc', session.video.ssrc.toString(),
      '-f', 'rtp',
      '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
      '-srtp_out_params', session.video.srtp_key.toString('base64') + session.video.srtp_salt.toString('base64'),
      `srtp://${session.targetAddress}:${session.video.port}?rtcpport=${session.video.port}&pkt_size=1316`,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { env: process.env });
    
    ws.on('message', (data) => {
      ffmpeg.stdin.write(data);
    });

    ws.on('error', (error) => {
      this.log.error('WebSocket error:', error);
    });

    this.ffmpegProcesses.set(request.sessionID, { ffmpeg, ws });
  }

  private async handleRTSPStream(rtspUrl: string, request: StartStreamRequest, session: any): Promise<void> {
    const ffmpegArgs = [
      '-re',
      '-rtsp_transport', 'tcp',
      '-i', rtspUrl,
      '-map', '0:0',
      '-vcodec', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-r', request.video.fps.toString(),
      '-f', 'rawvideo',
      '-tune', 'zerolatency',
      '-vf', `scale=${request.video.width}:${request.video.height}`,
      '-b:v', request.video.max_bit_rate + 'k',
      '-payload_type', request.video.pt.toString(),
      '-ssrc', session.video.ssrc.toString(),
      '-f', 'rtp',
      '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
      '-srtp_out_params', session.video.srtp_key.toString('base64') + session.video.srtp_salt.toString('base64'),
      `srtp://${session.targetAddress}:${session.video.port}?rtcpport=${session.video.port}&pkt_size=1316`,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { env: process.env });
    this.ffmpegProcesses.set(request.sessionID, { ffmpeg });
  }

  private async handleHTTPStream(httpUrl: string, request: StartStreamRequest, session: any): Promise<void> {
    const ffmpegArgs = [
      '-re',
      '-i', httpUrl,
      '-map', '0:0',
      '-vcodec', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-r', request.video.fps.toString(),
      '-f', 'rawvideo',
      '-tune', 'zerolatency',
      '-vf', `scale=${request.video.width}:${request.video.height}`,
      '-b:v', request.video.max_bit_rate + 'k',
      '-payload_type', request.video.pt.toString(),
      '-ssrc', session.video.ssrc.toString(),
      '-f', 'rtp',
      '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
      '-srtp_out_params', session.video.srtp_key.toString('base64') + session.video.srtp_salt.toString('base64'),
      `srtp://${session.targetAddress}:${session.video.port}?rtcpport=${session.video.port}&pkt_size=1316`,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { env: process.env });
    this.ffmpegProcesses.set(request.sessionID, { ffmpeg });
  }

  private async tryCommonStreamFormats(request: StartStreamRequest, session: any): Promise<void> {
    // Map camera names to potential stream identifiers
    const cameraMap: { [key: string]: string } = {
      'Front': 'front_camera',
      'Left Repeater': 'left_repeater',
      'Right Repeater': 'right_repeater',
      'Left Pillar': 'left_pillar',
      'Right Pillar': 'right_pillar',
      'Backup': 'rear_camera',
    };

    const cameraId = cameraMap[this.cameraName] || this.cameraName.toLowerCase().replace(' ', '_');
    
    // Try common streaming endpoints
    const commonEndpoints = [
      `rtsp://streaming.tesla.com/live/${this.vehicleId}/${cameraId}`,
      `http://streaming.tesla.com/hls/${this.vehicleId}/${cameraId}/playlist.m3u8`,
      `ws://streaming.tesla.com/ws/${this.vehicleId}/${cameraId}`,
    ];

    for (const endpoint of commonEndpoints) {
      try {
        this.log.debug(`Trying endpoint: ${endpoint}`);
        
        if (endpoint.startsWith('rtsp://')) {
          await this.handleRTSPStream(endpoint, request, session);
          return;
        } else if (endpoint.startsWith('http')) {
          await this.handleHTTPStream(endpoint, request, session);
          return;
        } else if (endpoint.startsWith('ws://')) {
          await this.handleWebSocketStream(endpoint, request, session);
          return;
        }
      } catch (error) {
        this.log.debug(`Failed to connect to ${endpoint}`);
        continue;
      }
    }

    // If all fails, show test pattern
    this.startTestPattern(request, session);
  }

  private startTestPattern(request: StartStreamRequest, session: any): void {
    this.log.info('Starting test pattern for', this.cameraName);
    
    const ffmpegArgs = [
      '-re',
      '-f', 'lavfi',
      '-i', `testsrc2=size=${request.video.width}x${request.video.height}:rate=${request.video.fps}`,
      '-f', 'lavfi',
      '-i', 'anullsrc',
      '-vcodec', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-r', request.video.fps.toString(),
      '-f', 'rawvideo',
      '-tune', 'zerolatency',
      '-vf', `drawtext=text='Tesla ${this.cameraName} Camera\\nConnecting...':fontsize=24:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2`,
      '-b:v', request.video.max_bit_rate + 'k',
      '-payload_type', request.video.pt.toString(),
      '-ssrc', session.video.ssrc.toString(),
      '-f', 'rtp',
      '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
      '-srtp_out_params', session.video.srtp_key.toString('base64') + session.video.srtp_salt.toString('base64'),
      `srtp://${session.targetAddress}:${session.video.port}?rtcpport=${session.video.port}&pkt_size=1316`,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { env: process.env });
    this.ffmpegProcesses.set(request.sessionID, { ffmpeg });
  }

  private stopStream(sessionId: string): void {
    const process = this.ffmpegProcesses.get(sessionId);
    
    if (process) {
      if (process.ffmpeg) {
        process.ffmpeg.kill('SIGTERM');
      }
      if (process.ws) {
        process.ws.close();
      }
      this.ffmpegProcesses.delete(sessionId);
    }
    
    this.sessions.delete(sessionId);
  }
}