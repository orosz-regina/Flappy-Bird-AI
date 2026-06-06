const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const POPULATION_SIZE = 150; 
const MUTATION_RATE = 0.2;  
const STAGNATION_LIMIT = 4; 

let birds = [];
let savedBirds = [];
let pipes = [];
let counter = 0;
let generation = 1;
let highScore = 0;
let currentScore = 0;

let currentBestBrain = null; // Az abszolút mentett bajnok agya a memóriában
let isTestMode = false;      
let stagnationCounter = 0;  

// --- NEURÁLIS HÁLÓZAT (STABIL MATEMATIKÁVAL) ---
class NeuralNetwork {
    constructor(weights) {
        // 3 bemenet + 1 Bias = 4 súly. Ha kap előre meghatározott súlyokat, azt használja.
        this.weights = weights ? [...weights] : Array.from({ length: 4 }, () => Math.random() * 2 - 1);
    }
    
    // A Sigmoid függvény gondoskodik róla, hogy a számok ne szálhassanak el a végtelenbe
    sigmoid(x) {
        return 1 / (1 + Math.exp(-x));
    }

    predict(inputs) {
        let sum = 0;
        for (let i = 0; i < inputs.length; i++) {
            sum += inputs[i] * this.weights[i];
        }
        sum += this.weights[3]; // Bias hozzáadása
        
        // Ha a kimenet nagyobb, mint 50%, akkor ad ki ugrási parancsot (true)
        return this.sigmoid(sum) > 0.5; 
    }
    
    mutate() {
        this.weights = this.weights.map(w => Math.random() < MUTATION_RATE ? w + (Math.random() * 0.4 - 0.2) : w);
    }
}

// --- JÁTÉKOS (MADÁR) OSZTÁLY ---
class Bird {
    constructor(brain, isElite = false) {
        this.x = 60; 
        this.y = canvas.height / 2; 
        this.r = 12;
        
        // Reszponzív, azonnali Flappy fizika
        this.gravity = 0.8;   
        this.velocity = 0; 
        this.lift = -11;    
        
        this.score = 0; 
        this.isElite = isElite; 
        this.brain = brain ? brain : new NeuralNetwork();
        this.canJump = true; // Megakadályozza, hogy a folyamatos ugrási parancs felülírja a gravitációt
    }
    
    up() { 
        if (this.canJump || this.velocity > 0) {
            this.velocity = this.lift; 
            this.canJump = false; // Kikapcsoljuk, amíg az AI nem küld egy "nem ugrás" (false) jelet
        }
    }
    
    think(closestPipe) {
        if (!closestPipe) return;
        
        let pipeCenter = closestPipe.top + (closestPipe.spacing / 2);
        // RELATÍV ELTÉRÉS: Ha a madár a lyuk alatt van, ez pozitív, ha felette, negatív
        let yDiff = (pipeCenter - this.y) / canvas.height; 

        // Biztonságos távolság: Ha a madár már belépett a cső alá, a távolság fixen 0, nem lesz negatív
        let xDiff = Math.max(0, (closestPipe.x - this.x) / canvas.width);

        let inputs = [
            yDiff,                                   
            this.velocity / 12,                      
            xDiff  
        ];
        
        if (this.brain.predict(inputs)) {
            this.up();
        } else {
            this.canJump = true; // Újra engedélyezzük az ugrást, ha az AI fegyelmezetten kivárta a zuhanást
        }
    }
    
    update(closestPipe) {
        this.velocity += this.gravity; 
        if (this.velocity > 12) this.velocity = 12; // Sebességplafon zuhanáskor
        this.y += this.velocity;

        // SZIGORÚ FITNESS PONTOZÁS (Csak a lyuk követéséért jár pont, nincs ingyen túlélési bónusz)
        if (this.y < canvas.height && this.y > 0) {
            if (closestPipe) {
                let pipeCenter = closestPipe.top + (closestPipe.spacing / 2);
                let distanceToCenter = Math.abs(this.y - pipeCenter);
                // Minél közelebb repül a lyuk mértani közepéhez, annál több pontot kap képkockánként
                this.score += Math.max(0, 1 - (distanceToCenter / (canvas.height / 2)));
            }
        }
    }
    
    draw() {
        ctx.fillStyle = this.isElite ? "rgb(255, 50, 50)" : "rgba(255, 255, 0, 0.4)";
        ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2); ctx.fill();
        if (this.isElite) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke(); }
    }
}

// --- AKADÁLY (OSZLOP) OSZTÁLY ---
class Pipe {
    constructor() {
        this.spacing = 160; 
        this.top = Math.random() * (canvas.height - this.spacing - 120) + 60;
        this.bottom = canvas.height - (this.top + this.spacing); 
        this.x = canvas.width; this.w = 50; this.speed = 3;
    }
    hits(bird) {
        if (bird.y - bird.r < this.top || bird.y + bird.r > canvas.height - this.bottom) {
            if (bird.x + bird.r > this.x && bird.x - bird.r < this.x + this.w) return true;
        }
        return false;
    }
    update() { this.x -= this.speed; }
    draw() {
        ctx.fillStyle = "#2e7d32";
        ctx.fillRect(this.x, 0, this.w, this.top);
        ctx.fillRect(this.x, canvas.height - this.bottom, this.w, this.bottom);
    }
}

// --- MENTÉS (FÁJL LETÖLTÉSE) ---
function downloadThinking() {
    let targetBrain = isTestMode && birds.length > 0 ? birds[0].brain : currentBestBrain;
    if (!targetBrain) { alert("Nincs menthető AI adat! Várd meg, amíg valaki pontot szerez."); return; }
    const fileContent = `window.mentettAgy = ${JSON.stringify(targetBrain.weights, null, 2)};`;
    const blob = new Blob([fileContent], { type: "application/javascript" });
    const dataUri = URL.createObjectURL(blob);
    let linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', `gondolkodas.js`); 
    linkElement.click();
    URL.revokeObjectURL(dataUri);
}

// --- ÜZEMMÓD KEZELŐ (ATOMBIRTOS MEMÓRIA-ÁTADÁSSAL) ---
function toggleMode() {
    isTestMode = !isTestMode;
    const modeStatus = document.getElementById("modeStatus");
    const saveBtn = document.getElementById("saveBtn");
    const status = document.getElementById("status");

    pipes = []; 
    counter = 0; 
    currentScore = 0;
    document.getElementById("current").innerText = currentScore;

    if (isTestMode) {
        modeStatus.innerText = "AI tesztelése";
        modeStatus.style.color = "#ef5350";
        if (status) status.style.display = "none";
        saveBtn.innerText = "Tesztelt AI Mentése"; 
        
        let brainToUse = null;
        if (currentBestBrain) {
            console.log("%c BAJNOK BETÖLTVE! Súlyok:", "background: #2e7d32; color: #fff", currentBestBrain.weights);
            brainToUse = new NeuralNetwork(currentBestBrain.weights);
        } else if (window.mentettAgy) {
            console.log("%c INTERNETES FÁJL BETÖLTVE! Súlyok:", "background: #1565c0; color: #fff", window.mentettAgy);
            brainToUse = new NeuralNetwork(window.mentettAgy);
            currentBestBrain = new NeuralNetwork(window.mentettAgy);
        } else {
            console.warn("Nincs mentett agy a memóriában! Random madár indul.");
            brainToUse = new NeuralNetwork();
        }
        
        birds = [new Bird(brainToUse, true)];
    } else {
        modeStatus.innerText = "Betanítás (Tömeges)";
        modeStatus.style.color = "#ffca28";
        if (status) status.style.display = "block";
        saveBtn.innerText = "Aktuális AI Mentése";

        generation = 1; highScore = 0; currentBestBrain = null; stagnationCounter = 0;
        document.getElementById("high").innerText = highScore;
        document.getElementById("gen").innerText = generation;
        birds = Array.from({ length: POPULATION_SIZE }, () => new Bird());
    }
}

// --- JAVÍTOTT EVOLÚCIÓS MOTOR (CSAK A VALÓDI TUDÁST JUTALMAZZA) ---
function nextGeneration() {
    if (isTestMode) {
        if (currentBestBrain) {
            birds = [new Bird(new NeuralNetwork(currentBestBrain.weights), true)];
        } else {
            birds = [new Bird(new NeuralNetwork(), true)];
        }
        pipes = []; counter = 0; pipes.push(new Pipe()); return;
    }

    let bestOfGen = savedBirds.reduce((max, bird) => bird.score > max.score ? bird : max, savedBirds[0]);
    stagnationCounter++;

    // SZIGORÚ SZŰRÉS: Csak akkor mentjük el örök bajnoknak, ha komoly pontot gyűjtött a lyuk közepén
    if (bestOfGen && bestOfGen.score >= 150) { 
        if (!currentBestBrain || bestOfGen.score > currentBestBrain.score) {
            currentBestBrain = new NeuralNetwork(bestOfGen.brain.weights);
            console.log("%c ÚJ VALÓDI BAJNOK RÖGZÍTVE! Tiszta fitness pont: " + Math.floor(bestOfGen.score), "color: #2e7d32; font-weight: bold;");
            stagnationCounter = 0;
        }
    }

    // Ha a generáció lusta volt, vagy beragadt a fejlődés, könyörtelen reset következik
    if (!bestOfGen || bestOfGen.score < 40 || stagnationCounter > STAGNATION_LIMIT) {
        console.log("Populáció resetelve a fejlődés érdekében.");
        birds = Array.from({ length: POPULATION_SIZE }, () => new Bird());
        if (stagnationCounter > STAGNATION_LIMIT) {
            highScore = 0; generation = 1;
            document.getElementById("high").innerText = highScore;
            currentBestBrain = null;
        }
        stagnationCounter = 0;
    } else {
        birds = [];
        for (let i = 0; i < POPULATION_SIZE; i++) {
            let childBrain = new NeuralNetwork(currentBestBrain.weights);
            if (i > 0) childBrain.mutate(); // Az első madár a módosítatlan elit klón, a többi mutálódik
            birds.push(new Bird(childBrain));
        }
    }

    generation++;
    document.getElementById("gen").innerText = generation;
    savedBirds = []; pipes = []; counter = 0;
}

// --- FŐ JÁTÉKCIKLUS ---
function loop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    if (counter % 100 === 0) pipes.push(new Pipe());
    counter++;

    // Csak olyan csövet mutatunk bemenetként az AI-nak, aminek a hátulja még nem ment el a madár X pozíciója (60) mellett
    let closestPipe = null;
    for (let i = 0; i < pipes.length; i++) {
        if (pipes[i].x + pipes[i].w > 60) { 
            closestPipe = pipes[i]; 
            break; 
        }
    }

    // Szinkronizált mozgások
    for (let bird of birds) { 
        bird.think(closestPipe); 
        bird.update(closestPipe); 
    }
    for (let pipe of pipes) {
        pipe.update();
    }

    // Ütközésvizsgálat
    for (let i = pipes.length - 1; i >= 0; i--) {
        for (let j = birds.length - 1; j >= 0; j--) {
            if (pipes[i].hits(birds[j]) || birds[j].y >= canvas.height || birds[j].y <= 0) {
                let deadBird = birds.splice(j, 1)[0];
                
                // Ha a plafonra tapadt vagy a földre esett, büntetésből lenullázzuk a pontszámát
                if (deadBird.y >= canvas.height || deadBird.y <= 0) {
                    deadBird.score = 0;
                }
                
                savedBirds.push(deadBird); 
            }
        }
        
        // Ha a cső sikeresen elhagyta a képernyőt
        if (pipes[i].x + pipes[i].w < 0) {
            pipes.splice(i, 1); 
            currentScore++;
            document.getElementById("current").innerText = currentScore;
            
            if (currentScore > highScore) { 
                highScore = currentScore; 
                document.getElementById("high").innerText = highScore; 
            }
        }
    }

    // Tiszta rajzolás a ciklus legvégén
    for (let pipe of pipes) pipe.draw();
    for (let bird of birds) bird.draw();
    
    if (birds.length === 0) {
        nextGeneration();
        currentScore = 0;
        document.getElementById("current").innerText = currentScore;
    }
    
    let aliveEl = document.getElementById("alive");
    if (aliveEl) aliveEl.innerText = birds.length;
    
    requestAnimationFrame(loop);
}

// Indítás
birds = Array.from({ length: POPULATION_SIZE }, () => new Bird());
loop();