const canvas = document.querySelector("canvas");

// Web GPU code here!
if (!navigator.gpu) {
    throw new Error("webGPU not supported on this browser");
}

const adapter = await navigator.gpu.requestAdapter();
if (!adapter) {
    throw new Error("No appropriate GPUAdapter found.");
} 

const device = await adapter.requestDevice();
const context = canvas.getContext("webgpu");
const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
context.configure({
    device: device,
    format: canvasFormat,
});

const vertices = new Float32Array([
//  X,   Y,
 -0.8, -0.8, // Triangle 1
  0.8, -0.8,
  0.8,  0.8,

 -0.8, -0.8, // Triangle 2
  0.8,  0.8,
 -0.8,  0.8,
]);

const vertexBuffer = device.createBuffer({
    label: "cell vertices", // label for error traces
    size: vertices.byteLength, // size of buffer (datatype bytes * number of values)
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, // vertex data, able to copy into it
});
// copy vertex data into the buffer
device.queue.writeBuffer(vertexBuffer, /*bufferOffset=*/0, vertices);

// define the vertex data structure so GPU understands what to do with data
const vertexBufferLayout = {
    arrayStride:  8, // number bytes to skip forward for next vertex value
    attributes: [{
        format: "float32x2", // comes from list of GPUVertexFormat types (we have 2 32bitfloats for each vertex [ie x, and y])
        offset: 0,
        shaderLocation: 0,
    }],
};

// Shader gets passed to WebGPU as a string
const cellShaderModule = device.createShaderModule({
    label: 'cell shader',
    code: `
        // shader code here
        @vertex
        fn vertexMain(@location(0) pos: vec2f) -> @builtin(position) vec4f {
            return vec4f(pos.x, pos.y, 0, 1); 
        }

        @fragment
        fn fragmentMain() -> @location(0) vec4f {
            return vec4f(1,0,0,1); // (red, green, blue, alpha)
        }
    `
});

const cellPipeline = device.createRenderPipeline({
    label: 'cell pipeline',
    layout: 'auto',
    vertex: {
        module: cellShaderModule,
        entryPoint: 'vertexMain',
        buffers: [vertexBufferLayout]
    },
    fragment: {
        module: cellShaderModule,
        entryPoint: 'fragmentMain',
        targets: [{
            format: canvasFormat
        }]
    }
});
// Configure (encode) the commands we want to execute on the GPU
const encoder = device.createCommandEncoder();
const pass = encoder.beginRenderPass({
    colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        loadOp: "clear", // clear current texture
        clearValue: { r: 0.3, g: 0.8, b: 0.7, a: 1.0 },
        storeOp: "store",// save texture after our commands
    }]
});

pass.setPipeline(cellPipeline);
pass.setVertexBuffer(0, vertexBuffer);
pass.draw(vertices.length / 2); // 6 vertices
pass.end();

// Create the command buffer and submit it to the queue.
device.queue.submit([encoder.finish()]);


