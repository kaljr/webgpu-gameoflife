const GRID_SIZE = 32;
const UPDATE_INTERVAL = 200;
let step = 0;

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

// Create a uniform buffer that describes the grid
// Uniforms are variables that are passed to every invocation of a shader
const uniformArray = new Float32Array([GRID_SIZE, GRID_SIZE]);
const uniformBuffer = device.createBuffer({
    label: 'grid uniforms',
    size: uniformArray.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(uniformBuffer, 0, uniformArray);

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

// Create array for state of each cell
const cellStateArray = new Uint32Array(GRID_SIZE * GRID_SIZE);

// Create storage buffer to hold cell state
const cellStateStorage = [
    device.createBuffer({
      label: 'cell state a',
      size: cellStateArray.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }),
    device.createBuffer({
      label: 'cell state b',
      size: cellStateArray.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
];

for (let i=0; i < cellStateArray.length; i +=3) {
    cellStateArray[i] = 1;
}
device.queue.writeBuffer(cellStateStorage[0], 0, cellStateArray);

for (let i = 0; i < cellStateArray.length; i++) {
    cellStateArray[i] = i % 2;
}
device.queue.writeBuffer(cellStateStorage[1], 0, cellStateArray);

// Shader gets passed to WebGPU as a string
const cellShaderModule = device.createShaderModule({
    label: 'cell shader',
    code: `
        // shader code here
        struct VertexInput {
            @location(0) pos: vec2f,
            @builtin(instance_index) instanceID: u32,
        };

        struct VertexOutput {
            @builtin(position) pos: vec4f,
            @location(0) cell: vec2f,
        };

        @group(0) @binding(0) var<uniform> grid: vec2f;
        @group(0) @binding(1) var<storage> cellState: array<u32>;

        @vertex
        fn vertexMain(input: VertexInput) -> VertexOutput {
            let i = f32(input.instanceID);
            let cell = vec2f(i % grid.x, floor(i / grid.x));
            let cellOffset = cell / grid * 2;
            let state = f32(cellState[input.instanceID]);
            let gridPos = (input.pos * state + 1) / grid - 1 + cellOffset; // let in WGSL is equivalent to const in JS
            var output: VertexOutput;
            output.pos = vec4f(gridPos, 0, 1);
            output.cell = cell;

            return output; 
        }

        @fragment
        fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
            let c = input.cell / grid;
            return vec4f(c, 1-c.x, 1); // (red, green, blue, alpha)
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

const bindGroups = [
    device.createBindGroup({
        label: 'cell renderer bind group a',
        layout: cellPipeline.getBindGroupLayout(0),
        entries: [{
            binding: 0,
            resource: { buffer: uniformBuffer }
        },
        {
            binding: 1,
            resource: { buffer: cellStateStorage[0] }
        }],
    }),
    device.createBindGroup({
          label: 'cell renderer bind group b',
          layout: cellPipeline.getBindGroupLayout(0),
          entries: [{
              binding: 0,
              resource: { buffer: uniformBuffer }
          },
          {
            binding: 1,
            resource: { buffer: cellStateStorage[1] }
          }],
    }),
];

function updateGrid() {
    step++;

    // Configure (encode) the commands we want to execute on the GPU
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
        colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            loadOp: "clear", // clear current texture
            clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 },
            storeOp: "store",// save texture after our commands
        }]
    });

    pass.setPipeline(cellPipeline);
    pass.setVertexBuffer(0, vertexBuffer);
    pass.setBindGroup(0, bindGroups[step % 2]);
    pass.draw(vertices.length / 2, GRID_SIZE * GRID_SIZE); // 6 vertices
    pass.end();

    // Create the command buffer and submit it to the queue.
    device.queue.submit([encoder.finish()]);
}

// Not using requestAnimationFrame in order to slow down animation updates
setInterval(updateGrid, UPDATE_INTERVAL)

