import "../styles/Overall_info.css"

function OverAllInfo() {
    return (
        <>
            <div className="overall-Info" style={{}}>
                <div style={{display: "flex", justifyContent: "center", textAlign: "center", padding: 5}}>
                    <p style={{fontSize: 20, fontFamily: "sans-serif", fontWidth: 100}}>Overall Information</p><p style={{fontSize: 20, margin: 10}}>🔗</p><p style={{fontSize: 20, margin: 10}}>⋮</p>

                </div>
                <div className="description">
                    <div className="tasks-done">
                        <p style={{fontSize: 30, fontFamily: "sans-serif", fontWidth: 100, color: "white"}}>42</p>
                        <div className="tasks-description">
                            <p>Task done for all time</p>
                        </div>
                    </div>
                    <h3 style={{fontSize: 20}}>┃</h3>
                    <div className="projects-stopped">
                        <p style={{fontSize: 30, fontFamily: "sans-serif", fontWidth: 100, color: "white"}}>2</p>
                        <div className="project-description">
                            <p>projects are stopped</p>
                        </div>
                    </div>
                </div>
                <div className="progress-bar-container">
                    <div className="segment yellow" style={{ flex: 11 }}></div>
                    <div className="segment pink" style={{ flex: 14 }}></div>
                    <div className="segment purple" style={{ flex: 28 }}></div>
                </div>
                <div className="numbers">
                    <div className="number" style={{backgroundColor: "#673ab7"}}>
                        <p style={{fontSize: "20px", margin: "3px", fontFamily: "sans-serif"}}>🗂️</p>
                        <p style={{fontSize: "20px"}}>27</p>
                        <p>Projects</p>
                    </div>
                    <div className="number" style={{backgroundColor: "#e91e63"}}>
                        <p style={{fontSize: "20px", margin: "3px", fontFamily: "sans-serif"}}>🔄</p>
                        <p style={{fontSize: "20px"}}>14</p>
                        <p>In Progress</p>
                    </div>
                    <div className="number" style={{backgroundColor: "#ffc107"}}>                        
                        <p style={{fontSize: "20px", margin: "3px", fontFamily: "sans-serif"}}>✅</p>
                        <p style={{fontSize: "20px"}}>11</p>
                        <p>Completed</p>
                    </div>
                </div>
            </div>
            <div className="week-progress">

            </div>
            <div className="month-progress">

            </div>
        </>
    )
}

export default OverAllInfo